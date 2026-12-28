'use client';

import React, { useState } from 'react';
import { Alert, Button, Modal } from '@/components/ui';

interface ResetModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectTitle: string;
  projectId: string;
  onResetComplete: () => void;
}

export default function ResetModal({ isOpen, onClose, projectTitle, projectId, onResetComplete }: ResetModalProps) {
  const [resetType, setResetType] = useState<'difficulty_only' | 'full_practice'>('difficulty_only');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleReset = async () => {
    setIsSubmitting(true);
    setError(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reset_type: resetType }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || 'Reset failed');
      }
      onResetComplete();
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to reset progress');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      title="Reset Project Progress"
      description={`${projectTitle} · Other projects in your account remain untouched.`}
      footer={
        <>
          <Button variant="outline" disabled={isSubmitting} onClick={onClose}>Cancel</Button>
          <Button
            variant={resetType === 'full_practice' ? 'danger' : 'primary'}
            loading={isSubmitting}
            onClick={() => void handleReset()}
          >
            {!isSubmitting && 'Confirm Reset'}
          </Button>
        </>
      }
    >
      <div className="space-y-2.5">
        <label
          className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 ui-transition ${
            resetType === 'difficulty_only' ? 'border-accent bg-accent-soft/50' : 'border-border hover:border-border-bright'
          }`}
        >
          <input
            type="radio"
            name="resetType"
            checked={resetType === 'difficulty_only'}
            onChange={() => setResetType('difficulty_only')}
            className="mt-0.5 accent-indigo-600"
          />
          <span>
            <span className="block text-xs font-semibold text-ink">Reset Difficulty Only</span>
            <span className="mt-0.5 block text-[11px] text-ink-muted">
              Resets current level to Level 1 (Foundation) and clears topic cooldowns, but retains your attempt history and accuracy stats.
            </span>
          </span>
        </label>
        <label
          className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 ui-transition ${
            resetType === 'full_practice' ? 'border-danger bg-danger-soft/50' : 'border-border hover:border-border-bright'
          }`}
        >
          <input
            type="radio"
            name="resetType"
            checked={resetType === 'full_practice'}
            onChange={() => setResetType('full_practice')}
            className="mt-0.5 accent-rose-600"
          />
          <span>
            <span className="block text-xs font-semibold text-danger-ink">Reset All Practice Progress</span>
            <span className="mt-0.5 block text-[11px] text-ink-muted">
              Permanently clears all question attempts, topic mastery scores, and practice sessions for this project.
            </span>
          </span>
        </label>
      </div>
      {error && <Alert tone="danger" className="mt-4">{error}</Alert>}
    </Modal>
  );
}
