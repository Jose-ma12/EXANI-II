// Due dates are calendar days in Mexico City, whatever the server's time zone (Render runs in UTC)
const MEXICO_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' })

/** "YYYY-MM-DD" of `date` in Mexico City. */
export const mexicoDay = (date = new Date()) => MEXICO_DAY.format(date)

/** Calendar day of a due date: a plain "YYYY-MM-DD" as is, a full timestamp converted to Mexico City. */
export const dueDay = (value: string) => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : mexicoDay(new Date(value)))

/** True once the due day is over in Mexico City (the due day itself is still on time). */
export const isPastDue = (value: string | null | undefined, now = new Date()) => !!value && dueDay(value) < mexicoDay(now)
