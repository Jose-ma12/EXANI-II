/*
 * Teacher exports (CSV and Excel). The pieces live in ./teacherReports/: build.ts (report data),
 * format.ts (labels and shared columns), csv.ts and xlsx.ts.
 */
export { buildClassroomReport, buildStudentReport, type ClassroomReport, type ClassroomReportData, type StudentReport } from './teacherReports/build.js'
export { classroomCsv, studentCsv } from './teacherReports/csv.js'
export { classroomXlsx, studentXlsx } from './teacherReports/xlsx.js'
