/** Step 2 (medical) and the workflow step bar (afwan-api /data-entry/...). */

import type { StepRecordSummary } from '@/types/workflow'

export type MedicalResult = 'fit' | 'unfit'

/**
 * not_started: no medical slip date yet (only in the Passport list); pending: slip date
 * entered, no result yet (Medical → Pending). expiring_soon is a fit result with 14 days
 * or fewer left.
 */
export type MedicalStatus =
  'not_started' | 'pending' | 'fit' | 'expiring_soon' | 'expired' | 'unfit'

export type StepState =
  | 'not_started'
  | 'done'
  | 'needs_attention'
  | 'pending'
  | 'passed'
  | 'failed'
  | 'expired'
  | 'locked'
  | 'ready'
  | 'waiting'
  | 'in_process'
  | 'rejected'
  | 'completed'

export interface WorkflowStep {
  key: string
  label: string
  state: StepState
  enabled: boolean
  /** Steps 3+: the latest record of this step, if any. */
  record?: StepRecordSummary | null
}

/** A passport's progress through the steps. */
export interface PassportWorkflow {
  steps: WorkflowStep[]
  /** First enabled step that is not done; null when all are done. */
  current_step: string | null
}

/** A medical centre as embedded in a medical record (and the data-entry lookup items). */
export interface MedicalCenterSummary {
  id: number
  name: string
}

/** A medical centre on the management page (the operations head). */
export interface MedicalCenter extends MedicalCenterSummary {
  is_active: boolean
  /** Passports whose medical slip names it (deleted ones not counted). */
  passports_count: number
  /** No passport has ever named it (deleted ones included); else deactivate it instead. */
  can_delete: boolean
  created_at: string
  updated_at: string
}

/** A medical record as embedded in a passport (current_medical). Dates are YYYY-MM-DD. */
export interface MedicalSummary {
  id: number
  medical_date: string
  result: MedicalResult
  /** Null for unfit results. */
  valid_until: string | null
  days_left: number | null
  remarks: string | null
  recorded_by: { id: number; name: string } | null
  created_at: string
}

/** A full medical record (history, save responses). */
export interface MedicalRecord extends MedicalSummary {
  passport_entry_id: number
  result_label: string
  updated_by: number | null
  updated_at: string
  can: { update: boolean; delete: boolean }
}

export interface MedicalWarning {
  code: string
  message: string
}

/** Response of POST /passports/{id}/medicals and PATCH /medicals/{id}. */
export interface MedicalSaveResponse {
  data: MedicalRecord
  passport: {
    id: number
    medical_status: MedicalStatus
    medical_status_label: string
    current_medical_id: number | null
    workflow: PassportWorkflow
  }
  warnings: MedicalWarning[]
}

/**
 * A passport's medical slip ("MYGRAM"). Entering its date moves the passport from
 * not_started into Medical → Pending; a result can only be recorded after that.
 */
export interface MedicalSlip {
  /** YYYY-MM-DD */
  date: string | null
  medical_center: MedicalCenterSummary | null
}

/**
 * Body of PATCH /passports/{id}/medical-slip. The medical date and centre are optional here
 * (entered in step 1 of "Mark as FIT"); left out, the saved ones stay.
 */
export interface MedicalSlipPayload {
  /** YYYY-MM-DD; required (null clears it, only while no result is recorded). */
  medical_slip_date: string | null
  medical_center_id?: number | null
  /** YYYY-MM-DD, today or earlier; null clears it (not once a result exists). */
  medical_date?: string | null
}

/** Counts of one stage: total plus per status (pending/unfit for medical; waiting/in_process/rejected after). */
export type StageCounts = { total: number } & Record<string, number>

export interface WorkflowSummary {
  steps: { key: string; label: string; short_label?: string; order?: number; enabled: boolean }[]
  /** total_all counts every passport (unfit included); total_active leaves unfit out. */
  step1: { total_all: number; total_active: number; incomplete: number }
  /** fit includes expiring_soon. */
  step2: {
    not_started?: number
    pending: number
    fit: number
    expiring_soon: number
    expired: number
    unfit: number
  }
  step3: { enabled: boolean; ready: number }
  /** Passports currently at each stage (by step key). */
  stages?: Record<string, StageCounts>
  /** Passports that finished the last step (departed). */
  completed?: number
  /**
   * Each step page's tab counts (by step key, then tab key), the same scope as the list's
   * `tab_counts`: the step bar and the sidebar show the Pending one.
   */
  step_tabs?: Record<string, Record<string, number>>
}
