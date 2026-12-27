import api from '@/lib/api'
import type { PassportEntry } from '@/types/passport'
import type {
  MedicalResult,
  MedicalSlipPayload,
  MedicalRecord,
  MedicalSaveResponse,
} from '@/types/medical'

const BASE = '/api/data-entry'

/** A passport's medical history, newest first. */
export async function listMedicals(passportId: number): Promise<MedicalRecord[]> {
  const { data } = await api.get<{ data: MedicalRecord[] }>(
    `${BASE}/passports/${passportId}/medicals`,
  )
  return data.data
}

/**
 * Sets the date the passport goes (or went) for its medical: today or earlier (Dhaka
 * date), and with medicalCenterId its medical centre too (step 1 of "Mark as FIT"; the
 * re-test sends only the date). Needs the medical slip date; locked once a result is
 * recorded (admins excepted).
 */
export async function updateMedicalDate(
  passportId: number,
  medicalDate: string,
  medicalCenterId?: number,
): Promise<PassportEntry> {
  const { data } = await api.patch<{ data: PassportEntry }>(
    `${BASE}/passports/${passportId}/medical-date`,
    medicalCenterId === undefined
      ? { medical_date: medicalDate }
      : { medical_date: medicalDate, medical_center_id: medicalCenterId },
  )
  return data.data
}

/**
 * Records the result for the passport's medical date. Fit needs the medical date and centre
 * saved first (step 1) and the issue and expiry dates printed on it (expiry after issue,
 * issue not in the future). Unfit needs none: without a medical date it is recorded for today.
 */
export async function recordMedicalResult(
  passportId: number,
  result: MedicalResult,
  dates?: { issue_date: string; expiry_date: string },
): Promise<MedicalSaveResponse> {
  const { data } = await api.post<MedicalSaveResponse>(
    `${BASE}/passports/${passportId}/medical-result`,
    result === 'fit' ? { result, ...dates } : { result },
  )
  return data
}

/**
 * Cancels the passport's current medical result (the operations head, until Calling starts):
 * back to Medical → Pending. The result stays in the history as cancelled.
 */
export async function cancelMedicalResult(passportId: number): Promise<void> {
  await api.post(`${BASE}/passports/${passportId}/medical-result/cancel`)
}

/**
 * Saves a passport's medical slip (MYGRAM date). Entering the date moves the passport from
 * "not started" into Medical → Pending. The medical date and centre are entered later, in
 * step 1 of "Mark as FIT". Returns the updated passport.
 */
export async function updateMedicalSlip(
  passportId: number,
  payload: MedicalSlipPayload,
): Promise<PassportEntry> {
  const { data } = await api.patch<{ data: PassportEntry }>(
    `${BASE}/passports/${passportId}/medical-slip`,
    payload,
  )
  return data.data
}

/**
 * The medical slip dates of the ticked passports (user, 2026-12-27): a date per passport, one
 * processing agent's passports only. They become one new final medical group.
 */
export async function bulkMedicalSlip(
  slips: { passport_id: number; medical_slip_date: string }[],
): Promise<{ group: { id: number; name: string }; count: number }> {
  const { data } = await api.post<{ data: { group: { id: number; name: string }; count: number } }>(
    `${BASE}/medical-slips/bulk`,
    { slips },
  )
  return data.data
}
