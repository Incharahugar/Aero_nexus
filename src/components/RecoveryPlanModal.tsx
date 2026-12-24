import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  type Disruption,
  DISRUPTION_TYPE_LABELS,
  RECOVERY_PRIORITY_LABELS,
  RECOVERY_STATUS_LABELS,
  type RecoveryPlan,
  RecoveryPriority,
  RecoveryStatus,
  type ValidationIssue,
} from '../db/models';
import { isoToUtcInput, utcInputToIso } from '../lib/format';

interface RecoveryPlanModalProps {
  isOpen: boolean;
  editingPlan: RecoveryPlan | null;
  defaultDisruptionId?: string;
  disruptions: Disruption[];
  onClose: () => void;
  onSave: (
    payload: Partial<RecoveryPlan>,
    originalId?: string
  ) => { ok: true } | { ok: false; issues: ValidationIssue[] };
}

export function RecoveryPlanModal({
  isOpen,
  editingPlan,
  defaultDisruptionId,
  disruptions,
  onClose,
  onSave,
}: RecoveryPlanModalProps) {
  const [id, setId] = useState('');
  const [disruptionId, setDisruptionId] = useState('');
  const [recoveryStrategy, setRecoveryStrategy] = useState('');
  const [actionDescription, setActionDescription] = useState('');
  const [assignedTeam, setAssignedTeam] = useState('');
  const [priority, setPriority] = useState<RecoveryPriority>(RecoveryPriority.MEDIUM);
  const [estimatedRecoveryTime, setEstimatedRecoveryTime] = useState('');
  const [status, setStatus] = useState<RecoveryStatus>(RecoveryStatus.PENDING);
  const [completedAt, setCompletedAt] = useState('');
  const [issues, setIssues] = useState<ValidationIssue[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    if (editingPlan) {
      setId(editingPlan.id);
      setDisruptionId(editingPlan.disruptionId);
      setRecoveryStrategy(editingPlan.recoveryStrategy);
      setActionDescription(editingPlan.actionDescription);
      setAssignedTeam(editingPlan.assignedTeam);
      setPriority(editingPlan.priority);
      setEstimatedRecoveryTime(editingPlan.estimatedRecoveryTime);
      setStatus(editingPlan.status);
      setCompletedAt(
        editingPlan.completedAt ? isoToUtcInput(editingPlan.completedAt) : ''
      );
    } else {
      setId('');
      setDisruptionId(defaultDisruptionId ?? disruptions[0]?.id ?? '');
      setRecoveryStrategy('');
      setActionDescription('');
      setAssignedTeam('');
      setPriority(RecoveryPriority.MEDIUM);
      setEstimatedRecoveryTime('');
      setStatus(RecoveryStatus.PENDING);
      setCompletedAt('');
    }
    setIssues([]);
  }, [isOpen, editingPlan, defaultDisruptionId, disruptions]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const getFieldError = (field: string) =>
    issues.find((issue) => issue.field === field)?.message;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const resolvedCompletedAt = completedAt.trim()
      ? utcInputToIso(completedAt)
      : status === RecoveryStatus.COMPLETED
        ? new Date().toISOString()
        : null;

    const result = onSave(
      {
        id,
        disruptionId,
        recoveryStrategy,
        actionDescription,
        assignedTeam,
        priority,
        estimatedRecoveryTime,
        status,
        completedAt: resolvedCompletedAt,
      },
      editingPlan?.id
    );
    if (result.ok) {
      onClose();
    } else {
      setIssues(result.issues);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recovery-plan-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2
              id="recovery-plan-modal-title"
              className="text-base font-semibold text-slate-900"
            >
              {editingPlan ? 'Edit Recovery Plan' : 'Add Recovery Plan'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Associate a recovery action plan with an existing disruption record.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-4 overflow-y-auto px-6 py-5"
          noValidate
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="rcp-id"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Recovery Plan ID
              </label>
              <input
                id="rcp-id"
                type="text"
                value={id}
                onChange={(e) => setId(e.target.value)}
                placeholder="RCP-7006"
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('id') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('id') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('id')}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="rcp-disruption"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Associated Disruption (FK)
              </label>
              <select
                id="rcp-disruption"
                value={disruptionId}
                onChange={(e) => setDisruptionId(e.target.value)}
                className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('disruptionId') ? 'border-red-500' : 'border-slate-300'
                }`}
              >
                <option value="">Select disruption</option>
                {disruptions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.id} — {DISRUPTION_TYPE_LABELS[item.disruptionType]} (
                    {item.affectedFlightIds.join(', ')})
                  </option>
                ))}
              </select>
              {getFieldError('disruptionId') && (
                <p className="mt-1 text-xs text-red-600">
                  {getFieldError('disruptionId')}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="rcp-strategy"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Recovery Strategy
              </label>
              <input
                id="rcp-strategy"
                type="text"
                value={recoveryStrategy}
                onChange={(e) => setRecoveryStrategy(e.target.value)}
                placeholder="e.g., Gate Reallocation & Crew Swap"
                className={`w-full rounded-md border px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('recoveryStrategy') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('recoveryStrategy') && (
                <p className="mt-1 text-xs text-red-600">
                  {getFieldError('recoveryStrategy')}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="rcp-team"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Assigned Team
              </label>
              <input
                id="rcp-team"
                type="text"
                value={assignedTeam}
                onChange={(e) => setAssignedTeam(e.target.value)}
                placeholder="e.g., Hub Operations Control"
                className={`w-full rounded-md border px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('assignedTeam') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('assignedTeam') && (
                <p className="mt-1 text-xs text-red-600">
                  {getFieldError('assignedTeam')}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="rcp-priority"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Priority
              </label>
              <select
                id="rcp-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as RecoveryPriority)}
                className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('priority') ? 'border-red-500' : 'border-slate-300'
                }`}
              >
                {Object.values(RecoveryPriority).map((value) => (
                  <option key={value} value={value}>
                    {RECOVERY_PRIORITY_LABELS[value]}
                  </option>
                ))}
              </select>
              {getFieldError('priority') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('priority')}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="rcp-eta"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Estimated Recovery Time
              </label>
              <input
                id="rcp-eta"
                type="text"
                value={estimatedRecoveryTime}
                onChange={(e) => setEstimatedRecoveryTime(e.target.value)}
                placeholder="e.g., 90 min"
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('estimatedRecoveryTime')
                    ? 'border-red-500'
                    : 'border-slate-300'
                }`}
              />
              {getFieldError('estimatedRecoveryTime') && (
                <p className="mt-1 text-xs text-red-600">
                  {getFieldError('estimatedRecoveryTime')}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="rcp-status"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Recovery Status
              </label>
              <select
                id="rcp-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as RecoveryStatus)}
                className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('status') ? 'border-red-500' : 'border-slate-300'
                }`}
              >
                {Object.values(RecoveryStatus).map((value) => (
                  <option key={value} value={value}>
                    {RECOVERY_STATUS_LABELS[value]}
                  </option>
                ))}
              </select>
              {getFieldError('status') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('status')}</p>
              )}
            </div>
          </div>

          <div>
            <label
              htmlFor="rcp-action"
              className="mb-1.5 block text-xs font-medium text-slate-700"
            >
              Action Description
            </label>
            <textarea
              id="rcp-action"
              rows={3}
              value={actionDescription}
              onChange={(e) => setActionDescription(e.target.value)}
              placeholder="Step-by-step operational recovery plan..."
              className={`w-full rounded-md border px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                getFieldError('actionDescription') ? 'border-red-500' : 'border-slate-300'
              }`}
            />
            {getFieldError('actionDescription') && (
              <p className="mt-1 text-xs text-red-600">
                {getFieldError('actionDescription')}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="rcp-completed"
              className="mb-1.5 block text-xs font-medium text-slate-700"
            >
              Completion Date &amp; Time (UTC, optional)
            </label>
            <input
              id="rcp-completed"
              type="datetime-local"
              value={completedAt}
              onChange={(e) => setCompletedAt(e.target.value)}
              className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                getFieldError('completedAt') ? 'border-red-500' : 'border-slate-300'
              }`}
            />
            <p className="mt-1 text-xs text-slate-500">
              Automatically populated with the current UTC time if status is set to Completed.
            </p>
            {getFieldError('completedAt') && (
              <p className="mt-1 text-xs text-red-600">{getFieldError('completedAt')}</p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={disruptions.length === 0}
              className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {editingPlan ? 'Save Changes' : 'Create Recovery Plan'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
