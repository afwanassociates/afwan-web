import api from '@/lib/api'
import { businessToday, toDisplayDate } from '@/lib/dates'
import type { ReferenceSummary, ReferenceType } from '@/types/passport'
import type {
  CompanyCounts,
  CompanyReport,
  CompanyReportParams,
  ReferencePassportsParams,
  ReportPassports,
  ReportPlace,
  ReferenceReport,
  ReferenceReportParams,
} from '@/types/report'

const BASE = '/api/reports'

/** Passport counts over every passport (the dashboard cards of every role). */
export async function fetchReportSummary(): Promise<CompanyCounts> {
  const { data } = await api.get<{ data: CompanyCounts }>(`${BASE}/summary`)
  return data.data
}

/** One page of the company report with the totals of every filtered company. */
export async function fetchCompanyReport(params: CompanyReportParams): Promise<CompanyReport> {
  const { data } = await api.get<CompanyReport>(`${BASE}/companies`, { params })
  return data
}

/**
 * Downloads the company report as CSV (same filters and sort, every page). Returns the file
 * name.
 */
export function downloadCompanyReportCsv(
  params: Omit<CompanyReportParams, 'page' | 'per_page'>,
): Promise<string> {
  return downloadCsv(`${BASE}/companies`, params, 'company-report')
}

/**
 * Gets a report (or a step page's tab) as CSV and gives the browser the file through a
 * temporary link. The file name comes from the response, else `<prefix>-<today>.csv`.
 */
export async function downloadCsv(url: string, params: object, prefix: string): Promise<string> {
  const response = await api.get<Blob>(url, {
    params: { ...params, export: 'csv' },
    responseType: 'blob',
  })
  const disposition = String(response.headers['content-disposition'] ?? '')
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition)
  const fileName = match?.[1]
    ? decodeURIComponent(match[1])
    : `${prefix}-${toDisplayDate(businessToday())}.csv`

  const href = URL.createObjectURL(response.data)
  const link = document.createElement('a')
  link.href = href
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(href), 1000)
  return fileName
}

/** The filters of a company's passport list (and the totals-row list of every company). */
export interface CompanyPassportsParams {
  page?: number
  per_page?: number
  /** Only the passports of this column (Medical pending, In process, …). */
  place?: ReportPlace
  /** Only this reference's passports. */
  reference_id?: number
}

/**
 * Downloads a company's passports as CSV (reference-wise; the same column and reference filter
 * as the list). Returns the file name.
 */
export function downloadCompanyPassportsCsv(
  companyId: number,
  params: Pick<CompanyPassportsParams, 'place' | 'reference_id'> = {},
): Promise<string> {
  return downloadCsv(`${BASE}/companies/${companyId}/passports`, params, 'company-passports')
}

/** A company's passports, reference-wise (15 per page by default). */
export async function fetchCompanyPassports(
  companyId: number,
  params: CompanyPassportsParams = {},
): Promise<ReportPassports> {
  const { data } = await api.get<ReportPassports>(`${BASE}/companies/${companyId}/passports`, {
    params,
  })
  return data
}

/**
 * The passports behind a totals-row number of the Company report: every company's (the
 * report's country, company and reference filters), reference-wise.
 */
export async function fetchAllCompanyPassports(
  params: CompanyPassportsParams & { country_code?: string; company_id?: number } = {},
): Promise<ReportPassports> {
  const { data } = await api.get<ReportPassports>(`${BASE}/company-passports`, { params })
  return data
}

/* ---------- Reference report ---------- */

/** One page of the reference report with the totals of every filtered reference. */
export async function fetchReferenceReport(
  params: ReferenceReportParams,
): Promise<ReferenceReport> {
  const { data } = await api.get<ReferenceReport>(`${BASE}/reference-report`, { params })
  return data
}

/** Downloads the reference report as CSV (same filters and sort, every page). */
export function downloadReferenceReportCsv(
  params: Omit<ReferenceReportParams, 'page' | 'per_page'>,
): Promise<string> {
  return downloadCsv(`${BASE}/reference-report`, params, 'reference-report')
}

/** A reference's passports, newest first (15 per page by default). */
export async function fetchReferencePassports(
  referenceId: number,
  params: ReferencePassportsParams = {},
): Promise<ReportPassports> {
  const { data } = await api.get<ReportPassports>(
    `${BASE}/reference-report/${referenceId}/passports`,
    { params },
  )
  return data
}

/**
 * The passports behind a totals-row number of the References report: every reference's
 * (the report's type and company filters), optionally of one column.
 */
export async function fetchAllReferencePassports(
  params: ReferencePassportsParams & { type?: ReferenceType; reference_id?: number } = {},
): Promise<ReportPassports> {
  const { data } = await api.get<ReportPassports>(`${BASE}/reference-report/passports`, {
    params,
  })
  return data
}

/**
 * Downloads a reference's passports as CSV (newest first; the same column and company filter
 * as the list). Returns the file name.
 */
export function downloadReferencePassportsCsv(
  referenceId: number,
  params: Pick<ReferencePassportsParams, 'place' | 'company_id'> = {},
): Promise<string> {
  return downloadCsv(
    `${BASE}/reference-report/${referenceId}/passports`,
    params,
    'reference-passports',
  )
}

/* ---------- Reference options ---------- */

/**
 * Up to 20 references for the company report's "Filter by reference" dropdown (accounts
 * cannot use the data-entry lookup); with `company_id`, only references of that company.
 */
export async function fetchReportReferences(params: {
  q?: string
  company_id?: number
}): Promise<ReferenceSummary[]> {
  const { data } = await api.get<{ data: ReferenceSummary[] }>(`${BASE}/references`, {
    params: { q: params.q || undefined, company_id: params.company_id },
  })
  return data.data
}
