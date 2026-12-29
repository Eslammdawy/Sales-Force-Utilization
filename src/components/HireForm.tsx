import { useEffect, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Eye, EyeOff, Loader2, Save } from 'lucide-react';
import { useForm } from 'react-hook-form';
import {
  cleanSheetName,
  prefillHireName,
  validateClientSheetName,
} from '../domain/liveHires.ts';
import {
  HireFormSchema,
  parseHireFormValues,
  type HireFormValues,
  type ParsedHireFormValues,
} from '../domain/schemas.ts';
import { ApiError } from '../remote/sheetsApi.ts';
import type { OrgLevel } from '../types/domain.ts';
import {
  cn,
  getTodayIsoDate,
  normalizeDateForInput,
} from '../utils/formatters.ts';

interface HireFormProps {
  mode: 'create' | 'edit';
  level: OrgLevel;
  positionUsername: string;
  isLiveMode?: boolean;
  currentSheetName?: string;
  initialValues?: {
    employeeName: string;
    hiringDate: string;
    salaryEgp: number;
    yearsOfExperience: number;
  };
  onSubmit: (values: ParsedHireFormValues & { sheetName?: string }) => Promise<void>;
  onCancel?: () => void;
}

export function HireForm({
  mode,
  level,
  positionUsername,
  isLiveMode = false,
  currentSheetName = '',
  initialValues,
  onSubmit,
  onCancel,
}: HireFormProps) {
  const [salaryVisible, setSalaryVisible] = useState(mode === 'create');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [sheetNameInput, setSheetNameInput] = useState('');
  const [sheetNameEdited, setSheetNameEdited] = useState(false);
  const [sheetNameError, setSheetNameError] = useState<string | null>(null);

  const defaultValues: HireFormValues = {
    employeeName: initialValues?.employeeName ?? '',
    hiringDate: initialValues
      ? normalizeDateForInput(initialValues.hiringDate) || getTodayIsoDate()
      : getTodayIsoDate(),
    salaryEgp:
      initialValues !== undefined ? String(initialValues.salaryEgp) : '',
    yearsOfExperience:
      initialValues !== undefined
        ? String(initialValues.yearsOfExperience)
        : '',
  };

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<HireFormValues>({
    resolver: zodResolver(HireFormSchema),
    defaultValues,
  });

  const watchedEmployeeName = watch('employeeName');

  useEffect(() => {
    if (isLiveMode && !sheetNameEdited) {
      setSheetNameInput(prefillHireName(currentSheetName, watchedEmployeeName ?? ''));
      setSheetNameError(null);
    }
  }, [isLiveMode, sheetNameEdited, currentSheetName, watchedEmployeeName]);

  useEffect(() => {
    setSalaryVisible(mode === 'create');
    setSubmitError(null);
    setSheetNameEdited(false);
    setSheetNameError(null);
    setSheetNameInput(currentSheetName);
    reset({
      employeeName: initialValues?.employeeName ?? '',
      hiringDate: initialValues
        ? normalizeDateForInput(initialValues.hiringDate) || getTodayIsoDate()
        : getTodayIsoDate(),
      salaryEgp:
        initialValues !== undefined ? String(initialValues.salaryEgp) : '',
      yearsOfExperience:
        initialValues !== undefined
          ? String(initialValues.yearsOfExperience)
          : '',
    });
  }, [
    mode,
    positionUsername,
    initialValues?.employeeName,
    initialValues?.hiringDate,
    initialValues?.salaryEgp,
    initialValues?.yearsOfExperience,
    reset,
  ]);

  const handleFormSubmit = handleSubmit(async (rawValues) => {
    setSubmitError(null);
    setSheetNameError(null);
    const parsed = parseHireFormValues(rawValues);
    let finalSheetName: string | undefined;
    if (isLiveMode) {
      const cleaned = cleanSheetName(sheetNameInput);
      const err = validateClientSheetName(cleaned);
      if (err) {
        setSheetNameError(err);
        return;
      }
      finalSheetName = cleaned;
    }
    try {
      await onSubmit(
        isLiveMode ? { ...parsed, sheetName: finalSheetName } : parsed,
      );
    } catch (err) {
      if (err instanceof ApiError && err.field === 'newName') {
        setSheetNameError(err.message);
      } else if (err instanceof ApiError && err.code === 'CONFLICT') {
        setSubmitError(`Conflict: ${err.message}`);
      } else {
        setSubmitError(
          err instanceof Error ? err.message : 'Failed to save hire record.',
        );
      }
    }
  });

  const isEdit = mode === 'edit';
  const idPrefix = `hire-${positionUsername.replace(/[^a-z0-9_-]/gi, '_')}`;

  return (
    <form onSubmit={handleFormSubmit} noValidate className="space-y-3.5">
      {submitError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 px-3 py-2 text-xs text-red-700 dark:text-red-300"
        >
          {submitError}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {/* Employee Name */}
        <div className="sm:col-span-2">
          <label
            htmlFor={`${idPrefix}-name`}
            className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
          >
            Employee Name <span className="text-red-500">*</span>
          </label>
          <input
            id={`${idPrefix}-name`}
            type="text"
            autoComplete="off"
            autoFocus
            placeholder={`Enter full name for this ${level} position`}
            {...register('employeeName')}
            className={cn(
              'w-full h-9 rounded-lg border bg-white dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2',
              errors.employeeName
                ? 'border-red-400 focus:border-red-500 focus:ring-red-500/20'
                : 'border-slate-300 dark:border-slate-700 focus:border-indigo-500 focus:ring-indigo-500/20',
            )}
          />
          {errors.employeeName && (
            <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
              {errors.employeeName.message}
            </p>
          )}
        </div>

        {/* CRM Sheet Name preview (live Google Sheets mode only) */}
        {isLiveMode && (
          <div className="sm:col-span-2">
            <label
              htmlFor={`${idPrefix}-sheet-name`}
              className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              Name to write in Google Sheet (preview){' '}
              <span className="text-red-500">*</span>
            </label>
            <input
              id={`${idPrefix}-sheet-name`}
              type="text"
              autoComplete="off"
              value={sheetNameInput}
              onChange={(e) => {
                setSheetNameEdited(true);
                setSheetNameInput(e.target.value);
                setSheetNameError(null);
              }}
              className={cn(
                'w-full h-9 rounded-lg border bg-white dark:bg-slate-800 px-3 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2',
                sheetNameError
                  ? 'border-red-400 focus:border-red-500 focus:ring-red-500/20'
                  : 'border-indigo-300 dark:border-indigo-700 focus:border-indigo-500 focus:ring-indigo-500/20',
              )}
            />
            {sheetNameError ? (
              <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
                {sheetNameError}
              </p>
            ) : (
              <p className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400">
                Replaces &ldquo;{currentSheetName}&rdquo;. You can edit this
                before saving (max 120 chars, no &ldquo;vac&rdquo;).
              </p>
            )}
          </div>
        )}

        {/* Hiring Date */}
        <div>
          <label
            htmlFor={`${idPrefix}-date`}
            className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
          >
            Hiring Date <span className="text-red-500">*</span>
          </label>
          <input
            id={`${idPrefix}-date`}
            type="date"
            {...register('hiringDate')}
            className={cn(
              'w-full h-9 rounded-lg border bg-white dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2',
              errors.hiringDate
                ? 'border-red-400 focus:border-red-500 focus:ring-red-500/20'
                : 'border-slate-300 dark:border-slate-700 focus:border-indigo-500 focus:ring-indigo-500/20',
            )}
          />
          {errors.hiringDate && (
            <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
              {errors.hiringDate.message}
            </p>
          )}
        </div>

        {/* Years of Experience */}
        <div>
          <label
            htmlFor={`${idPrefix}-exp`}
            className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
          >
            Years of Experience (0–50) <span className="text-red-500">*</span>
          </label>
          <input
            id={`${idPrefix}-exp`}
            type="number"
            min="0"
            max="50"
            step="0.5"
            placeholder="e.g. 3"
            {...register('yearsOfExperience')}
            className={cn(
              'w-full h-9 rounded-lg border bg-white dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 tabular-nums focus:outline-none focus:ring-2',
              errors.yearsOfExperience
                ? 'border-red-400 focus:border-red-500 focus:ring-red-500/20'
                : 'border-slate-300 dark:border-slate-700 focus:border-indigo-500 focus:ring-indigo-500/20',
            )}
          />
          {errors.yearsOfExperience && (
            <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
              {errors.yearsOfExperience.message}
            </p>
          )}
        </div>

        {/* Salary (EGP) */}
        <div className="sm:col-span-2">
          <label
            htmlFor={`${idPrefix}-salary`}
            className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1"
          >
            Monthly Salary (EGP) <span className="text-red-500">*</span>
          </label>
          <div className="relative">
            <input
              id={`${idPrefix}-salary`}
              type={isEdit && !salaryVisible ? 'password' : 'number'}
              inputMode="decimal"
              min={isEdit && !salaryVisible ? undefined : '1'}
              step={isEdit && !salaryVisible ? undefined : 'any'}
              autoComplete="off"
              placeholder="Positive amount in EGP, e.g. 18000"
              {...register('salaryEgp')}
              className={cn(
                'w-full h-9 rounded-lg border bg-white dark:bg-slate-800 pl-3 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 tabular-nums focus:outline-none focus:ring-2',
                isEdit ? 'pr-10' : 'pr-3',
                errors.salaryEgp
                  ? 'border-red-400 focus:border-red-500 focus:ring-red-500/20'
                  : 'border-slate-300 dark:border-slate-700 focus:border-indigo-500 focus:ring-indigo-500/20',
              )}
            />
            {isEdit && (
              <button
                type="button"
                onClick={() => setSalaryVisible((v) => !v)}
                aria-label={salaryVisible ? 'Hide salary' : 'Reveal salary'}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                {salaryVisible ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
              </button>
            )}
          </div>
          {errors.salaryEgp ? (
            <p className="mt-1 text-[11px] text-red-600 dark:text-red-400">
              {errors.salaryEgp.message}
            </p>
          ) : (
            <p className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400">
              {isLiveMode
                ? 'Stored in the private Hires tab in Google Sheets. Never cached in your browser.'
                : 'Stored locally in your browser (IndexedDB). Masked by default after saving.'}
            </p>
          )}
        </div>
      </div>

      <div className="flex items-center justify-end gap-2 pt-1">
        {onCancel && (
          <button
            type="button"
            disabled={isSubmitting}
            onClick={onCancel}
            className="h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={isSubmitting}
          className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-indigo-600 px-3.5 text-xs font-semibold text-white hover:bg-indigo-700 transition-colors cursor-pointer disabled:opacity-50"
        >
          {isSubmitting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          {isEdit ? 'Save Changes' : 'Record New Hire'}
        </button>
      </div>
    </form>
  );
}
