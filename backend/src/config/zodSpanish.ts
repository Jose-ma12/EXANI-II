import { z } from 'zod'

/*
 * Spanish validation messages for every schema (zod's defaults are English, e.g. "Too small"). A message
 * written in a schema still wins; this only replaces the generic ones that reach the admin forms.
 */
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export function spanishZodMessage(iss: z.core.$ZodRawIssue): string | undefined {
  switch (iss.code) {
    case 'invalid_type':
      return iss.input === undefined || iss.input === null ? 'Este campo es obligatorio.' : 'El valor no tiene el tipo esperado.'
    case 'too_small': {
      const min = Number(iss.minimum)
      if (iss.origin === 'string') return min <= 1 ? 'Este campo es obligatorio.' : `Debe tener al menos ${plural(min, 'carácter', 'caracteres')}.`
      if (iss.origin === 'array') return `Debe tener al menos ${plural(min, 'elemento', 'elementos')}.`
      return `Debe ser mayor o igual a ${min}.`
    }
    case 'too_big': {
      const max = Number(iss.maximum)
      if (iss.origin === 'string') return `Debe tener como máximo ${plural(max, 'carácter', 'caracteres')}.`
      if (iss.origin === 'array') return `Debe tener como máximo ${plural(max, 'elemento', 'elementos')}.`
      return `Debe ser menor o igual a ${max}.`
    }
    case 'invalid_format':
      if (iss.format === 'email') return 'El correo no es válido.'
      if (iss.format === 'url') return 'La URL no es válida.'
      return 'El formato no es válido.'
    case 'invalid_value':
      return `Elige un valor válido: ${iss.values.map(String).join(', ')}.`
    case 'invalid_union':
      return 'El valor no es válido.'
    case 'unrecognized_keys':
      return `Campos no reconocidos: ${iss.keys.join(', ')}.`
    default:
      return 'El valor no es válido.'
  }
}

z.config({ customError: spanishZodMessage })

/** Each problem with its field path ("options.2.text"), so a form can show it next to the field. */
export const zodIssues = (err: z.ZodError) => err.issues.map((i) => ({ path: i.path.map(String).join('.'), message: i.message }))
