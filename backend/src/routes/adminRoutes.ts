import { Router } from 'express'
import { requireAuthOrAdminKey } from '../middleware/auth.js'
import { adminPassageRoutes } from './admin/passages.js'
import { adminQuestionRoutes } from './admin/questions.js'
import { adminReportRoutes } from './admin/reports.js'
import { adminUserRoutes } from './admin/users.js'

export { TEMP_PASSWORD_TTL_MS } from './admin/users.js'

/*
 * /api/admin. Every route needs an editor/admin session or the x-admin-key header; the groups live in
 * ./admin/ (questions and uploads, passages, reports, users) and add their own stricter checks.
 */
export const adminRoutes = Router()

adminRoutes.use('/admin', requireAuthOrAdminKey)
adminRoutes.use(adminQuestionRoutes, adminPassageRoutes, adminReportRoutes, adminUserRoutes)
