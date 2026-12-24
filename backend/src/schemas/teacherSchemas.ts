import { z } from 'zod'

export const classroomCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).optional().default(''),
})

export const classroomPatchSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(500).optional(),
  isActive: z.boolean().optional(),
  regenerateCode: z.boolean().optional(),
}).refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Debes enviar al menos un campo a actualizar.' })

export const assignmentConfigSchema = z.object({
  mode: z.enum(['practice', 'full']),
  selectedModuleSlugs: z.array(z.string().min(1)).min(1).max(6),
  includeEnglish: z.boolean().default(false),
})

// Accepts "2026-12-31" or a full ISO timestamp; stored normalized as ISO. A bare date is the end of that day in
// Mexico City (UTC-6, no daylight saving time since 2022), whatever the time zone of the server
const dueDateSchema = z.string().trim().refine((v) => !Number.isNaN(Date.parse(v)), { message: 'Fecha límite inválida.' })
  .transform((v) => new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T23:59:59-06:00` : v).toISOString())

export const assignmentCreateSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(1000).optional().default(''),
  config: assignmentConfigSchema,
  dueDate: dueDateSchema.nullable().optional(),
})

export const assignmentPatchSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  description: z.string().trim().max(1000).optional(),
  config: assignmentConfigSchema.optional(),
  dueDate: dueDateSchema.nullable().optional(),
  isActive: z.boolean().optional(),
}).refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Debes enviar al menos un campo a actualizar.' })

export const noteCreateSchema = z.object({
  content: z.string().trim().min(1).max(4000),
  visibleToStudent: z.boolean().default(false),
  attemptId: z.string().trim().min(1).max(80).nullable().optional(),
})

export const notePatchSchema = z.object({
  content: z.string().trim().min(1).max(4000).optional(),
  visibleToStudent: z.boolean().optional(),
}).refine((v) => v.content !== undefined || v.visibleToStudent !== undefined, { message: 'Debes enviar content o visibleToStudent.' })

export const joinClassroomSchema = z.object({
  joinCode: z.string().trim().min(1).max(40),
})

export const roleSchema = z.enum(['student', 'teacher', 'editor', 'admin'])
