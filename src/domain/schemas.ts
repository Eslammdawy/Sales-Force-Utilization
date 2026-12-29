import { z } from 'zod';
import { LEVEL_ORDER } from '../config/sfuConfig.ts';

export const OrgLevelSchema = z.enum(LEVEL_ORDER);

const hiringDatePattern = /^(\d{4}-\d{2}-\d{2}|\d{8})$/;

export const HireRecordSchema = z.object({
  positionUsername: z.string().trim().min(1, 'Position username is required'),
  level: OrgLevelSchema,
  employeeName: z.string().trim().min(1, 'Employee name is required'),
  hiringDate: z
    .string()
    .trim()
    .regex(hiringDatePattern, 'Hiring date must be YYYY-MM-DD or YYYYMMDD'),
  salaryEgp: z
    .number({ message: 'Salary must be a number' })
    .finite('Salary must be a finite number')
    .positive('Salary must be greater than 0'),
  yearsOfExperience: z
    .number({ message: 'Years of experience must be a number' })
    .finite('Years of experience must be a finite number')
    .min(0, 'Years of experience cannot be negative')
    .max(50, 'Years of experience cannot exceed 50'),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  archived: z.boolean().optional(),
  overrideAcceptedForMonth: z.string().trim().optional(),
});

export type ValidatedHireRecord = z.infer<typeof HireRecordSchema>;

export const HireFormSchema = z.object({
  employeeName: z
    .string()
    .trim()
    .min(1, 'Employee name is required'),
  hiringDate: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Hiring date is required (YYYY-MM-DD)'),
  salaryEgp: z
    .string()
    .trim()
    .min(1, 'Salary is required')
    .refine((val) => {
      const n = Number(val.replace(/,/g, ''));
      return Number.isFinite(n) && n > 0;
    }, 'Salary must be a positive number'),
  yearsOfExperience: z
    .string()
    .trim()
    .min(1, 'Years of experience is required')
    .refine((val) => {
      const n = Number(val);
      return Number.isFinite(n) && n >= 0 && n <= 50;
    }, 'Years of experience must be between 0 and 50'),
});

export type HireFormValues = z.infer<typeof HireFormSchema>;

export interface ParsedHireFormValues {
  employeeName: string;
  hiringDate: string;
  salaryEgp: number;
  yearsOfExperience: number;
}

export function parseHireFormValues(values: HireFormValues): ParsedHireFormValues {
  return {
    employeeName: values.employeeName.trim(),
    hiringDate: values.hiringDate.trim(),
    salaryEgp: Number(values.salaryEgp.replace(/,/g, '')),
    yearsOfExperience: Number(values.yearsOfExperience.trim()),
  };
}

export function validateRequiredColumns(
  headers: string[],
  required: readonly string[],
  sheetName: string,
): void {
  const headerSet = new Set(headers.map((h) => h.trim()));
  const missing = required.filter((col) => !headerSet.has(col));
  if (missing.length > 0) {
    throw new Error(
      `Sheet "${sheetName}" is missing required column(s): ${missing.join(', ')}`,
    );
  }
}
