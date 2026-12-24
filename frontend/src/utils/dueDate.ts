// Due dates are calendar days in Mexico City, the same rule the server applies
const MEXICO_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric', month: '2-digit', day: '2-digit' })

/** Today in Mexico City as "YYYY-MM-DD" (the value format of <input type="date">). */
export const mexicoToday = (now = new Date()) => MEXICO_DAY.format(now)

const dueDay = (value: string) => (/^\d{4}-\d{2}-\d{2}$/.test(value) ? value : MEXICO_DAY.format(new Date(value)))

/** True once the due day is over (the due day itself is still on time). */
export const isPastDue = (value: string | null | undefined, now = new Date()) => !!value && dueDay(value) < mexicoToday(now)
