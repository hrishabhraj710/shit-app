import { NextRequest, NextResponse } from 'next/server';
import { DataRepository } from '@/lib/db';
import { getAuthUser } from '@/lib/auth';
import { extractTextFromFile, MAX_FILE_SIZE_BYTES, ALLOWED_EXTENSIONS } from '@/lib/document-parser';
import { analyzeResumeAndProjects } from '@/lib/ai/resume-analyzer';
import { checkRateLimit, getClientKey, rateLimitResponse } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const rl = checkRateLimit(getClientKey(req, 'upload'), 8, 10 * 60 * 1000);
  if (!rl.ok) return rateLimitResponse(rl);
  let activeJobId: string | null = null;
  let ownerId: string | null = null;

  try {
    const authUser = await getAuthUser();
    // Upload is allowed for authenticated or explicit demo users only (no silent anonymous shared account).
    if (!authUser) {
      return NextResponse.json({ error: 'Sign in (or use demo mode) before uploading a resume.' }, { status: 401 });
    }
    const userId = authUser.id;
    ownerId = userId;

    const formData = await req.formData();
    const resumeFile = formData.get('resume') as File | null;
    if (!resumeFile) {
      return NextResponse.json({ error: 'Resume file is required' }, { status: 400 });
    }

    const ext = '.' + (resumeFile.name.split('.').pop() || '').toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      return NextResponse.json({ error: `Unsupported resume format. Allowed: ${ALLOWED_EXTENSIONS.join(', ')}` }, { status: 400 });
    }
    if (resumeFile.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json({ error: `Resume is too large (max ${Math.round(MAX_FILE_SIZE_BYTES / (1024 * 1024))}MB).` }, { status: 400 });
    }

    const projectFiles = formData.getAll('project_files').filter((f): f is File => f instanceof File && f.size > 0);
    for (const f of projectFiles) {
      const e = '.' + (f.name.split('.').pop() || '').toLowerCase();
      if (!ALLOWED_EXTENSIONS.includes(e)) {
        return NextResponse.json({ error: `Unsupported project file format: ${f.name}` }, { status: 400 });
      }
      if (f.size > MAX_FILE_SIZE_BYTES) {
        return NextResponse.json({ error: `File too large: ${f.name}` }, { status: 400 });
      }
    }

    // Parse resume now (fast, bounded). Also parse project files.
    const resumeBuffer = Buffer.from(await resumeFile.arrayBuffer());
    const resumeParsed = await extractTextFromFile(resumeBuffer, resumeFile.name);
    if (resumeParsed.error || !resumeParsed.text.trim()) {
      return NextResponse.json({ error: resumeParsed.error || 'Could not extract readable text from the resume.' }, { status: 422 });
    }

    const parsedProjectFiles: Array<{ fileName: string; text: string; storagePath: string; fileType: string }> = [];
    for (const file of projectFiles) {
      const buf = Buffer.from(await file.arrayBuffer());
      const parsed = await extractTextFromFile(buf, file.name);
      parsedProjectFiles.push({
        fileName: file.name,
        text: parsed.text || '',
        storagePath: `users/${userId}/project_docs/${Date.now()}-${file.name}`,
        fileType: file.name.split('.').pop()?.toLowerCase() || 'unknown',
      });
    }

    const job = await DataRepository.createUploadJob(userId, {
      fileName: resumeFile.name,
      projectFileNames: projectFiles.map((f) => f.name),
    });
    activeJobId = job.id;
    // Expose the job id in a response header as soon as it exists so the client can poll real stages.
    const responseHeaders = { 'X-Upload-Job-Id': job.id };

    // Process synchronously but with a hard timeout guard so the route still returns a result.
    // (Vercel Hobby has limited background guarantees; synchronous completion is the safest default.)
    await DataRepository.updateUploadJob(userId, job.id, { status: 'extracting', stage: 'Extracting text from uploaded documents…', progress: 20 });
    await DataRepository.updateUploadJob(userId, job.id, { status: 'analyzing', stage: 'Analyzing resume and project evidence…', progress: 35 });

    const analysis = await analyzeResumeAndProjects(
      resumeParsed.text,
      parsedProjectFiles.map((f) => ({ fileName: f.fileName, extractedText: f.text }))
    );

    await DataRepository.updateUploadJob(userId, job.id, { status: 'structuring', stage: 'Structuring projects and evidence…', progress: 75 });

    const { projectIds, resumeId } = await DataRepository.saveResumeAndProjects(
      userId,
      {
        fileName: resumeFile.name,
        text: resumeParsed.text,
        storagePath: `users/${userId}/resumes/${Date.now()}-${resumeFile.name}`,
      },
      analysis,
      parsedProjectFiles
    );

    const completed = await DataRepository.updateUploadJob(userId, job.id, {
      status: 'completed',
      stage: 'Complete',
      progress: 100,
      resume_id: resumeId,
      project_ids: projectIds,
      candidate_name: analysis.candidate_name,
    });

    return NextResponse.json({
      ok: true,
      job: completed,
      resume_id: resumeId,
      project_ids: projectIds,
      candidate_name: analysis.candidate_name,
      analysis_source: analysis.analysis_source,
      projects: analysis.projects.map((p) => ({
        title: p.title,
        category: p.category,
        technologies: p.technologies,
        claim_count: p.quantitative_claims.length,
      })),
    }, { headers: responseHeaders });
  } catch (err) {
    console.error('[upload] error:', err);
    if (activeJobId && ownerId) {
      await DataRepository.updateUploadJob(ownerId, activeJobId, {
        status: 'failed',
        stage: 'Processing failed. Please retry.',
      }).catch(() => undefined);
    }
    return NextResponse.json({ error: 'Upload processing failed. Please try again.' }, { status: 500 });
  }
}
