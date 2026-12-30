import { useId, useRef, useState, type FormEvent } from 'react'
import { ArrowRight } from 'lucide-react'
import { ASSUMED_CAREER_START_AGE, ASSUMED_RETIREMENT_AGE, validateQuickStart, type QuickStartAnswers, type QuickStartErrors } from '../../app/quickStart'
import { NumberField } from '../../ui/NumberField'
import type { CopyLang } from '../../content/copy'
import { copy, DEFAULT_LANG } from '../../content/copy'
import './QuickStartForm.css'

export interface QuickStartFormProps {
  onSubmit: (answers: QuickStartAnswers) => void
  /** Answers already given elsewhere, such as on the Angaben pages. */
  initial?: Partial<QuickStartAnswers>
  lang?: CopyLang
  /** The visitor started answering; the next page can already load. */
  onStart?: () => void
}

const FIELDS = ['age', 'grossSalaryYear'] as const
const LABEL_KEY = { age: 'landing.form.age', grossSalaryYear: 'landing.form.income' } as const

/** The only two questions before the result. Everything else has a stated default. */
export function QuickStartForm({ onSubmit, initial, lang = DEFAULT_LANG, onStart }: QuickStartFormProps) {
  const id = useId()
  const t = (key: string) => copy.text(key, lang)
  const formRef = useRef<HTMLFormElement>(null)
  const [age, setAge] = useState<number | null>(initial?.age ?? null)
  const [grossSalaryYear, setGrossSalaryYear] = useState<number | null>(initial?.grossSalaryYear ?? null)
  const [errors, setErrors] = useState<QuickStartErrors>({})

  function submit(event: FormEvent) {
    event.preventDefault()
    const found = validateQuickStart({ age, grossSalaryYear })
    setErrors(found)
    const firstInvalid = FIELDS.findIndex((field) => found[field])
    if (firstInvalid >= 0) {
      formRef.current?.querySelectorAll<HTMLInputElement>('input')[firstInvalid]?.focus()
      return
    }
    onSubmit({ age: Math.floor(age!), grossSalaryYear: grossSalaryYear! })
  }

  const field = (name: typeof FIELDS[number], value: number | null, set: (next: number | null) => void, placeholder: string) => <div>
    <NumberField label={t(LABEL_KEY[name])} value={value} allowEmpty step={1} placeholder={placeholder}
      groupingDot={name === 'grossSalaryYear'} suffix={name === 'grossSalaryYear' ? '€' : undefined}
      onChange={(next) => { set(next); setErrors((current) => ({ ...current, [name]: undefined })) }} />
    {errors[name] && <p className="quick-start__error" role="alert">{errors[name]}</p>}
  </div>

  return (
    <form ref={formRef} className="quick-start" noValidate onFocus={onStart} onSubmit={submit} aria-describedby={`${id}-note`}>
      <div className="quick-start__fields">
        {field('age', age, setAge, '35')}
        {field('grossSalaryYear', grossSalaryYear, setGrossSalaryYear, '50.000')}
      </div>
      <button type="submit" className="quick-start__submit">
        {t('landing.form.submit')}<ArrowRight size={20} aria-hidden="true" />
      </button>
      <p id={`${id}-note`} className="quick-start__note">
        {t('landing.form.note').replace('{start}', String(ASSUMED_CAREER_START_AGE)).replace('{retirement}', String(ASSUMED_RETIREMENT_AGE))}
      </p>
    </form>
  )
}
