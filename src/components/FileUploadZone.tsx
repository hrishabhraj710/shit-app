'use client';

import React, { useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import GitHubProjectIngest from '@/components/GitHubProjectIngest';
import {
  UploadCloud, FileText, FileSpreadsheet, X, Loader2,
  Sparkles, ArrowRight, CheckCircle2,
} from 'lucide-react';
import { Alert, Badge, Button, Card, ProgressBar } from '@/components/ui';

interface SelectedFile {
  id: string;
  file: File;
  sizeFormatted: string;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function FileUploadZone() {
  const router = useRouter();
  const [resumeFile, setResumeFile] = useState<SelectedFile | null>(null);
  const [projectFiles, setProjectFiles] = useState<SelectedFile[]>([]);
  const [resumeDragOver, setResumeDragOver] = useState(false);
  const [projectDragOver, setProjectDragOver] = useState(false);

  const [isProcessing, setIsProcessing] = useState(false);
  const [processingStep, setProcessingStep] = useState('');
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [jobStage, setJobStage] = useState<{ status: string; stage: string; progress: number; error?: string } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const resumeInputRef = useRef<HTMLInputElement>(null);
  const projectInputRef = useRef<HTMLInputElement>(null);

  const acceptResume = (file: File | undefined) => {
    if (!file) return;
    setResumeFile({ id: `res-${Date.now()}`, file, sizeFormatted: formatFileSize(file.size) });
    setErrorMessage(null);
  };

  const acceptProjects = (files: FileList | File[]) => {
    const newFiles: SelectedFile[] = Array.from(files).map((file, idx) => ({
      id: `proj-${Date.now()}-${idx}`,
      file,
      sizeFormatted: formatFileSize(file.size),
    }));
    setProjectFiles((prev) => [...prev, ...newFiles]);
    setErrorMessage(null);
  };

  const handleUploadAndAnalyze = async () => {
    if (!resumeFile) {
      setErrorMessage('Please select a resume file (PDF, DOCX, or TXT) to analyze.');
      return;
    }

    setIsProcessing(true);
    setErrorMessage(null);
    setUploadPct(0);
    setJobStage(null);
    setProcessingStep('Uploading…');

    try {
      const formData = new FormData();
      formData.append('resume', resumeFile.file);
      projectFiles.forEach((f) => formData.append('project_files', f.file));

      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/upload');
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) {
          setUploadPct(Math.min(100, Math.round((e.loaded / e.total) * 100)));
          if (e.loaded < e.total) setProcessingStep('Uploading…');
        }
      };
      const uploaded = await new Promise<{ status: number; body: Record<string, unknown>; jobId: string | null }>((resolve, reject) => {
        xhr.onerror = () => reject(new Error('Network error while uploading. Check your connection and retry.'));
        xhr.onabort = () => reject(new Error('Upload was interrupted. Your answers and prior data are preserved.'));
        xhr.onload = () => {
          let body: Record<string, unknown> = {};
          try { body = JSON.parse(xhr.responseText) as Record<string, unknown>; } catch { body = {}; }
          resolve({ status: xhr.status, body, jobId: xhr.getResponseHeader('X-Upload-Job-Id') });
        };
        xhr.send(formData);
      });

      if (uploaded.status !== 200 || uploaded.body.ok !== true) {
        const msg = typeof uploaded.body.error === 'string' ? uploaded.body.error : 'Failed to analyze resume';
        throw new Error(msg);
      }

      setUploadPct(100);
      setProcessingStep('Finalizing analysis…');
      const jobId = uploaded.jobId;
      if (jobId) {
        for (let i = 0; i < 20; i++) {
          const res = await fetch(`/api/upload/${encodeURIComponent(jobId)}`, { cache: 'no-store' });
          if (res.ok) {
            const data = (await res.json()) as { job?: { status: string; stage: string; progress: number; error?: string } };
            const job = data.job;
            if (job) {
              setJobStage(job);
              setProcessingStep(job.stage || 'Analyzing…');
              if (job.status === 'failed') {
                throw new Error(job.error || 'Analysis failed. Your prior data is intact — please retry.');
              }
              if (job.status === 'completed') break;
            }
          }
          await new Promise((r) => setTimeout(r, 400));
        }
      }

      setProcessingStep('Processing complete. Opening your dashboard…');
      router.push('/dashboard');
      router.refresh();
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Analysis encountered an error. Please try again.');
      setIsProcessing(false);
    }
  };

  return (
    <div id="upload" className="w-full max-w-3xl mx-auto scroll-mt-20">
      <Card className="p-5 sm:p-8 shadow-elevated">
        <div className="text-center">
          <Badge tone="accent" dot className="mb-3 px-3 py-1">
            <Sparkles className="h-3.5 w-3.5" /> Evidence-grounded ingestion
          </Badge>
          <h2 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            Upload Your Resume &amp; Project Docs
          </h2>
          <p className="mt-2 text-sm text-ink-muted">
            Supported formats: PDF, DOCX, TXT, CSV, XLSX. Each project becomes an interactive practice module.
          </p>
        </div>

        <div className="mt-7 space-y-5">
          {/* Primary resume */}
          <div className="rounded-2xl border border-border bg-surface-subtle p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-ink-secondary">
                1. Primary Resume <span className="text-danger">*</span>
              </span>
              <span className="text-[11px] text-ink-muted">PDF, DOCX, TXT · max 12 MB</span>
            </div>

            {!resumeFile ? (
              <div
                role="button"
                tabIndex={0}
                aria-label="Select or drop your resume file"
                onClick={() => resumeInputRef.current?.click()}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); resumeInputRef.current?.click(); } }}
                onDragOver={(e) => { e.preventDefault(); setResumeDragOver(true); }}
                onDragLeave={() => setResumeDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault(); setResumeDragOver(false);
                  acceptResume(e.dataTransfer.files?.[0]);
                }}
                className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center cursor-pointer ui-transition ${
                  resumeDragOver ? 'border-accent bg-accent-soft/60' : 'border-border-bright bg-surface-1 hover:border-accent hover:bg-accent-soft/30'
                }`}
              >
                <UploadCloud className="mb-2 h-8 w-8 text-ink-muted" aria-hidden="true" />
                <p className="text-sm font-semibold text-ink">Click to browse or drop your resume</p>
                <p className="mt-1 text-xs text-ink-muted">Your document stays private to your workspace</p>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-1 p-3.5 shadow-xs">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                    <FileText className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">{resumeFile.file.name}</p>
                    <p className="text-xs text-ink-muted">{resumeFile.sizeFormatted}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setResumeFile(null)}
                  disabled={isProcessing}
                  aria-label="Remove selected resume"
                  className="rounded-lg p-1.5 text-ink-muted ui-transition hover:bg-surface-2 hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}
            <input
              ref={resumeInputRef}
              type="file"
              accept=".pdf,.docx,.txt"
              onChange={(e) => acceptResume(e.target.files?.[0])}
              className="hidden"
            />
          </div>

          {/* Supporting project files */}
          <div className="rounded-2xl border border-border bg-surface-subtle p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-ink-secondary">
                  2. Supporting Project Files (Optional)
                </span>
                <p className="mt-0.5 text-[11px] text-ink-muted">
                  Architecture docs, specs, schemas, or datasets to enrich project context.
                </p>
              </div>
              <Button type="button" variant="outline" size="sm" disabled={isProcessing} onClick={() => projectInputRef.current?.click()}>
                + Add Files
              </Button>
            </div>

            <input
              ref={projectInputRef}
              type="file"
              multiple
              accept=".pdf,.docx,.txt,.csv,.xlsx"
              onChange={(e) => { if (e.target.files) acceptProjects(e.target.files); e.target.value = ''; }}
              className="hidden"
            />

            {projectFiles.length === 0 ? (
              <div
                role="button"
                tabIndex={0}
                aria-label="Select or drop supporting project files"
                onClick={() => projectInputRef.current?.click()}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); projectInputRef.current?.click(); } }}
                onDragOver={(e) => { e.preventDefault(); setProjectDragOver(true); }}
                onDragLeave={() => setProjectDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault(); setProjectDragOver(false);
                  acceptProjects(e.dataTransfer.files);
                }}
                className={`flex items-center justify-center rounded-xl border border-dashed p-4 text-xs ui-transition cursor-pointer ${
                  projectDragOver ? 'border-accent bg-accent-soft/50 text-accent-ink' : 'border-border-bright bg-surface-1 text-ink-muted hover:border-accent'
                }`}
              >
                Drop files here or click to attach supporting docs
              </div>
            ) : (
              <div className="mt-2 max-h-48 space-y-2 overflow-y-auto pr-1">
                {projectFiles.map((pf) => (
                  <div key={pf.id} className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface-1 p-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-surface-2 text-ink-secondary">
                        {pf.file.name.endsWith('.csv') || pf.file.name.endsWith('.xlsx')
                          ? <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                          : <FileText className="h-4 w-4" aria-hidden="true" />}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-ink">{pf.file.name}</p>
                        <p className="text-[10px] text-ink-muted">{pf.sizeFormatted}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setProjectFiles((prev) => prev.filter((f) => f.id !== pf.id))}
                      disabled={isProcessing}
                      aria-label={`Remove ${pf.file.name}`}
                      className="rounded p-1 text-ink-muted ui-transition hover:bg-surface-2 hover:text-ink"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {errorMessage && (
            <Alert tone="danger" title="Upload could not be completed">{errorMessage}</Alert>
          )}

          {isProcessing && (
            <div className="rounded-xl border border-indigo-200 bg-accent-soft/50 p-3.5 text-xs text-ink-secondary" role="status" aria-live="polite">
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 font-semibold text-ink">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                  {jobStage?.stage || processingStep || 'Uploading…'}
                </span>
                <span className="tabular-nums text-ink-muted">
                  {jobStage ? `${jobStage.progress}%` : uploadPct !== null ? `${uploadPct}%` : ''}
                </span>
              </div>
              <ProgressBar value={jobStage?.progress ?? uploadPct ?? 0} label="Upload and analysis progress" className="mt-2" />
              {jobStage && <p className="mt-1.5 text-[11px] text-ink-muted">Server status: {jobStage.status}</p>}
            </div>
          )}

          <GitHubProjectIngest />

          <Button
            type="button"
            size="lg"
            disabled={isProcessing || !resumeFile}
            loading={isProcessing}
            onClick={() => void handleUploadAndAnalyze()}
            className="w-full"
          >
            {!isProcessing && <><CheckCircle2 className="h-4 w-4" /> Analyze My Resume <ArrowRight className="h-4 w-4" /></>}
          </Button>
        </div>
      </Card>
    </div>
  );
}
