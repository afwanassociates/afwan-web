<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import AppToast from '@/components/AppToast.vue'
import { useAuthStore } from '@/stores/auth'
import { ACCOUNTS_ROLES, APPROVALS_ROLES, seesAllApprovals } from '@/lib/accounts'
import { REPORT_ROLES, activePassportCount } from '@/lib/companyReport'
import {
  PASSPORT_MANAGER_ROLES,
  USER_MANAGER_ROLES,
  canAccessArea,
  homeRouteFor,
} from '@/lib/roles'
import { useApprovalBadge } from '@/composables/useApprovalBadge'
import { useAgentBadges } from '@/composables/useAgentBadges'
import { fetchReportSummary } from '@/api/reports'
import { settingsPagesFor } from '@/lib/settingsPages'
import { isRecordStep, stepPendingCount } from '@/lib/workflow'
import { useWorkflowStore } from '@/stores/workflow'
import { pageHeading } from '@/composables/usePageHeading'
import { canOpenPage, type PermissionKey } from '@/lib/permissions'
import ChangePasswordDialog from '@/components/staff/ChangePasswordDialog.vue'

const auth = useAuthStore()
const route = useRoute()
const router = useRouter()

const menuOpen = ref(false)
const isLoggingOut = ref(false)

/**
 * "Dashboard" (the user's own role dashboard only), plus the passport screens for anyone who
 * can open the data-entry area, "Companies" for every role that may see the report, "Users" for anyone who can open the admin area and "Settings"
 * for anyone who may open at least one settings page.
 */
interface NavItem {
  name: string
  label: string
  /** Also highlighted on any page under this path (e.g. every settings page). */
  section?: string
  /** Count shown next to the label, with words for screen readers. */
  badge?: { count: number; label: string }
  /** Route params (e.g. the step of a step page: { step: 'visa' }). */
  params?: Record<string, string>
  /** A dropdown group: the label opens and closes these links (`name` is only its key). */
  children?: NavItem[]
}

const workflow = useWorkflowStore()
watch(
  () => auth.user?.role,
  (role) => {
    if (role && canAccessArea(role, 'data_entry')) {
      workflow.load()
      workflow.loadConfig()
    }
  },
  { immediate: true },
)

// The approvals badge, refreshed on every page change (approving happens on several pages).
const approvals = useApprovalBadge()
watch(
  () => [auth.user?.role, route.fullPath] as const,
  ([role]) => {
    if (role && APPROVALS_ROLES.includes(role)) approvals.refresh()
  },
  { immediate: true },
)

// The recruitment agent badges: waiting for the Operations Head / the Accounts Head.
const agentBadges = useAgentBadges()
watch(
  () => [auth.user?.role, route.fullPath] as const,
  ([role]) => {
    if (role && (canOpenPage(role, 'agents.approvals') || canOpenPage(role, 'agents.changes')))
      agentBadges.refresh()
  },
  { immediate: true },
)

// The All Passports and Returned Passports badges: passports not returned (as the All Passports
// list) and the "Returned" count, refreshed on every page change (passports are added and returned on
// other pages).
const totalCount = ref<number | null>(null)
const returnedCount = ref<number | null>(null)
let returnedRequest = 0
watch(
  () => [auth.user?.role, route.fullPath] as const,
  async ([role]) => {
    if (!role || !(REPORT_ROLES as readonly string[]).includes(role)) return
    const id = ++returnedRequest
    try {
      const summary = await fetchReportSummary()
      if (id === returnedRequest) {
        totalCount.value = activePassportCount(summary)
        returnedCount.value = summary.returned
      }
    } catch {
      // The badge just stays as it was.
    }
  },
  { immediate: true },
)

const navItems = computed(() => {
  const role = auth.user?.role
  if (!role) return []
  const items: NavItem[] = [{ name: homeRouteFor(role).name, label: 'Dashboard' }]
  // The pages set on Settings → Permissions follow the user's own permissions.
  const can = (key: PermissionKey) => canOpenPage(role, key)
  // The Reports dropdown, right under Dashboard: the company-wise and reference-wise reports
  // (every role that sees reports) and the recruitment agent report (both heads and data entry).
  const reports: NavItem[] = []
  // Payment Report first (the super admin, admin and accounts head by default).
  if (can('report.payment'))
    reports.push({ name: 'payment-report', label: 'Payment Report', section: '/payment-report' })
  if (can('report.companies'))
    reports.push({ name: 'companies', label: 'Company Report', section: '/reports/companies' })
  if (can('report.references'))
    reports.push({
      name: 'reference-report',
      label: 'Reference Report',
      section: '/reports/references',
    })
  if (can('report.agents')) reports.push({ name: 'agent-report', label: 'Processing Agent Report' })
  // What the company paid each recruitment agent (the accounts team by default).
  if (can('accounts.agent_payments'))
    reports.push({
      name: 'accounts-agent-payments',
      label: 'Processing Agent Payments',
      section: '/accounts/agents',
    })
  // What the company paid each Malaysia agent (read-only, like Agent Payments).
  if (can('accounts.malaysia_agent_payments'))
    reports.push({
      name: 'accounts-malaysia-agent-payments',
      label: 'Malaysia Agent Payments',
      section: '/accounts/malaysia-agent-payments',
    })
  if (reports.length > 0) items.push({ name: 'reports', label: 'Reports', children: reports })
  // All Passports is read-only, so accounts see it too (without the data-entry screens).
  if (can('report.all_passports'))
    items.push({
      name: 'all-passports',
      label: 'All Passports',
      badge:
        totalCount.value === null ? undefined : { count: totalCount.value, label: 'passports' },
    })
  if (can('report.returned_passports'))
    items.push({
      name: 'returned-passports',
      label: 'Returned Passports',
      badge:
        returnedCount.value === null
          ? undefined
          : { count: returnedCount.value, label: 'returned' },
    })
  // The passport flow: each page set on Settings → Permissions (the passport team by default).
  if (canAccessArea(role, 'data_entry')) {
    if (can('flow.add_passport')) items.push({ name: 'passport-new', label: 'Add Passport' })
    const step2 = workflow.summary?.step2
    // Passports entered with no medical slip yet: the rows of the Passport Entry List.
    if (can('flow.entry_list'))
      items.push({
        name: 'passports',
        label: 'Passport Entry List',
        badge:
          step2?.not_started === undefined
            ? undefined
            : { count: step2.not_started, label: 'waiting for a medical slip' },
      })
    if (can('flow.medical'))
      items.push({
        name: 'medical',
        label: 'Medical',
        badge: step2 ? { count: step2.pending, label: 'pending' } : undefined,
      })
    // One item per recorded step (Calling, Visa, BMET, Flight, …) in workflow order, right
    // after Medical and just like it: label from the config, the Pending count as its badge.
    const steps = [...(workflow.config?.steps ?? [])]
      .filter((s) => s.enabled && isRecordStep(s))
      .sort((a, b) => a.order - b.order)
    for (const s of steps) {
      if (!can(`flow.step.${s.key}`)) continue
      // The step page's Pending tab count, the same number as the tab and the step bar.
      const pending = stepPendingCount(workflow.summary, s.key)
      items.push({
        name: 'step-page',
        params: { step: s.key },
        label: s.label,
        badge: pending === undefined ? undefined : { count: pending, label: 'pending' },
      })
    }
  }
  // Accounts: parties (with their ledger pages) and cash (book, receive, payment, transfer)
  // for the accounts team only, then approvals. Approvers (admins included) see "Approvals"
  // with the entries waiting; the accounts team sees "My entries" with their own entries
  // returned for correction.
  if (ACCOUNTS_ROLES.includes(role)) {
    if (can('accounts.parties'))
      items.push({ name: 'accounts-parties', label: 'Party / Owner', section: '/accounts/parties' })
    // Passport prices (standard and party rates): the accounts head by default.
    if (can('accounts.party_rates'))
      items.push({ name: 'accounts-party-rates', label: 'Party Rates' })
    if (can('accounts.cash'))
      items.push({
        name: 'accounts-cash-book',
        label: 'Cash Management',
        section: '/accounts/cash',
      })
    if (can('accounts.owner_loans'))
      items.push({ name: 'accounts-owner-loans', label: 'Owner loans' })
    if (can('accounts.malaysia_agents'))
      items.push({ name: 'accounts-malaysia-agents', label: 'Malaysia Agents' })
    if (can('accounts.bank_accounts'))
      items.push({ name: 'accounts-bank-accounts', label: 'Bank Accounts' })
    if (can('accounts.expense_types'))
      items.push({ name: 'accounts-expense-types', label: 'Expense Types' })
  }
  if (APPROVALS_ROLES.includes(role) && can('accounts.approvals')) {
    items.push({
      name: 'accounts-approvals',
      label: seesAllApprovals(role, can('accounts.approve')) ? 'Approvals' : 'My entries',
      badge:
        approvals.count.value === null
          ? undefined
          : {
              count: approvals.count.value,
              label: seesAllApprovals(role, can('accounts.approve'))
                ? 'waiting for approval'
                : 'returned to you',
            },
    })
  }
  // Recruitment Agent Approvals (the operations head by default), right above Users.
  if (can('agents.approvals')) {
    items.push({
      name: 'agent-approvals',
      label: 'Recruitment Agent Approvals',
      badge:
        agentBadges.approvals.value === null
          ? undefined
          : {
              // Agent assignments and undo requests together.
              count: agentBadges.approvals.value + (agentBadges.undoRequests.value ?? 0),
              label: 'waiting for approval',
            },
    })
  }
  // Agent Change (the accounts head), right above Users.
  if (can('agents.changes'))
    items.push({
      name: 'agent-changes',
      label: 'Agent Change',
      badge:
        agentBadges.changes.value === null
          ? undefined
          : { count: agentBadges.changes.value, label: 'waiting for you' },
    })
  // Users: for every role that manages another (admins, and the accounts head for accounts users).
  // The operations head has it under the Manage dropdown.
  const canManageUsers = USER_MANAGER_ROLES.includes(role)
  if (canManageUsers && !PASSPORT_MANAGER_ROLES.includes(role))
    items.push({ name: 'staff-users', label: 'Users' })
  // Manage: the lists everything else uses and the agents (each set on Settings → Permissions;
  // the operations head by default), and the operations head's users.
  const manage: NavItem[] = []
  if (can('manage.companies')) manage.push({ name: 'admin-companies', label: 'Companies' })
  if (can('manage.references')) manage.push({ name: 'admin-references', label: 'References' })
  if (can('manage.medical_centers'))
    manage.push({ name: 'admin-medical-centers', label: 'Medical Centers' })
  if (can('agents.list')) manage.push({ name: 'recruitment-agents', label: 'Recruitment Agents' })
  if (canManageUsers && PASSPORT_MANAGER_ROLES.includes(role))
    manage.push({ name: 'staff-users', label: 'Users' })
  if (manage.length > 0) items.push({ name: 'manage', label: 'Manage', children: manage })
  if (settingsPagesFor(role).length > 0) {
    items.push({ name: 'settings', label: 'Settings', section: '/admin/settings' })
  }
  return items
})

/** Dropdown groups opened by hand (a group with the current page is always open). */
const openGroups = ref<Set<string>>(new Set())
const groupIsOpen = (item: NavItem) =>
  openGroups.value.has(item.name) || Boolean(item.children?.some(isActive))

function toggleGroup(item: NavItem) {
  const next = new Set(openGroups.value)
  if (groupIsOpen(item)) {
    next.delete(item.name)
  } else {
    next.add(item.name)
  }
  openGroups.value = next
}

function isActive(item: NavItem): boolean {
  if (item.params)
    return (
      route.name === item.name &&
      Object.entries(item.params).every(([key, value]) => route.params[key] === value)
    )
  if (item.section) return route.path === item.section || route.path.startsWith(`${item.section}/`)
  return route.name === item.name
}

watch(
  () => route.fullPath,
  () => {
    menuOpen.value = false
    profileOpen.value = false
  },
)

const passwordOpen = ref(false)

/* ---------- The profile dropdown (Change password, Logout) ---------- */

const profileOpen = ref(false)
const profileRoot = ref<HTMLElement | null>(null)
/** "Operations Head" → "OH": the round badge on the profile button. */
const initials = computed(() =>
  (auth.user?.name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join(''),
)

/** Close when focus leaves the dropdown (a click or Tab elsewhere). */
function onProfileFocusOut(event: FocusEvent) {
  const next = event.relatedTarget as Node | null
  if (!next || !profileRoot.value?.contains(next)) profileOpen.value = false
}

/** Close on a click outside it (Safari does not focus buttons on click, so focusout alone is not enough). */
function onDocumentPointerDown(event: PointerEvent) {
  if (profileOpen.value && !profileRoot.value?.contains(event.target as Node))
    profileOpen.value = false
}
onMounted(() => document.addEventListener('pointerdown', onDocumentPointerDown))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocumentPointerDown))

function openChangePassword() {
  profileOpen.value = false
  passwordOpen.value = true
}

async function logout() {
  isLoggingOut.value = true
  try {
    await auth.logout()
  } catch {
    // The local session is cleared either way.
  } finally {
    isLoggingOut.value = false
    router.push({ name: 'login' })
  }
}

// Device-wise sizing of the staff portal (main.css, html.staff-ui): a little smaller text and
// spacing on phones and laptops, full size on large monitors. The public website is not affected.
onMounted(() => document.documentElement.classList.add('staff-ui'))
onBeforeUnmount(() => document.documentElement.classList.remove('staff-ui'))
</script>

<template>
  <div class="min-h-screen bg-primary-50/60" @keydown.esc="menuOpen = false">
    <!-- Mobile backdrop -->
    <div
      v-if="menuOpen"
      class="fixed inset-0 z-30 bg-primary-950/50 lg:hidden"
      aria-hidden="true"
      @click="menuOpen = false"
    />

    <aside
      id="staff-sidebar"
      class="sidebar-warm fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-primary-900 text-primary-100 transition-transform duration-200 motion-reduce:transition-none lg:translate-x-0"
      :class="menuOpen ? 'translate-x-0' : '-translate-x-full max-lg:invisible'"
      data-surface="dark"
    >
      <div class="flex h-16 items-center px-4">
        <!-- The company name as text in the logo's orange (no logo image), linking to the
             public website. The sidebar has the homepage's maroon and gold (.sidebar-warm). -->
        <RouterLink
          to="/"
          class="rounded-lg px-2 py-1 text-lg leading-tight font-bold tracking-wide text-flame-500 hover:text-accent-300"
          title="Public website"
          data-brand
        >
          Afwan Associates Ltd
        </RouterLink>
      </div>
      <div class="h-0.5 bg-accent-400" aria-hidden="true" />

      <nav aria-label="Staff portal" class="flex-1 overflow-y-auto p-3">
        <ul class="space-y-1">
          <li v-for="item in navItems" :key="`${item.name}-${item.params?.step ?? ''}`">
            <!-- A dropdown group: the label opens and closes its links. -->
            <template v-if="item.children">
              <button
                type="button"
                class="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium hover:bg-white/10 hover:text-white"
                :aria-expanded="groupIsOpen(item)"
                :aria-controls="`nav-group-${item.name}`"
                :data-nav-group="item.name"
                @click="toggleGroup(item)"
              >
                <span>{{ item.label }}</span>
                <svg
                  class="size-4 shrink-0 transition-transform"
                  :class="{ 'rotate-180': groupIsOpen(item) }"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  aria-hidden="true"
                >
                  <path
                    fill-rule="evenodd"
                    d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.17l3.71-3.94a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z"
                    clip-rule="evenodd"
                  />
                </svg>
              </button>
              <ul
                v-show="groupIsOpen(item)"
                :id="`nav-group-${item.name}`"
                class="mt-1 space-y-1 border-l border-white/15 pl-3"
              >
                <li v-for="child in item.children" :key="child.name">
                  <RouterLink
                    :to="{ name: child.name, params: child.params }"
                    class="block rounded-lg px-3 py-2 text-sm font-medium hover:bg-white/10 hover:text-white"
                    :class="{
                      'bg-white/15 text-white shadow-[inset_3px_0_0_var(--color-accent-400)]':
                        isActive(child),
                    }"
                    :aria-current="isActive(child) ? 'page' : undefined"
                  >
                    <span data-label>{{ child.label }}</span>
                  </RouterLink>
                </li>
              </ul>
            </template>
            <RouterLink
              v-else
              :to="{ name: item.name, params: item.params }"
              class="block rounded-lg px-3 py-2.5 text-sm font-medium hover:bg-white/10 hover:text-white"
              :class="{
                'bg-white/15 text-white shadow-[inset_3px_0_0_var(--color-accent-400)]':
                  isActive(item),
              }"
              :aria-current="isActive(item) ? 'page' : undefined"
            >
              <span class="flex items-center justify-between gap-2">
                <span data-label>{{ item.label }}</span>
                <span
                  v-if="item.badge"
                  class="min-w-6 rounded-full bg-accent-400 px-1.5 text-center text-xs font-bold text-primary-950 tabular-nums"
                  data-badge
                >
                  {{ item.badge.count }}<span class="sr-only">{{ ` ${item.badge.label}` }}</span>
                </span>
              </span>
            </RouterLink>
          </li>
        </ul>
      </nav>
    </aside>

    <div class="flex min-h-screen flex-col lg:pl-64">
      <header
        class="sticky top-0 z-20 flex h-16 items-center gap-3 bg-white/85 px-4 shadow-[0_6px_24px_-12px_rgb(21_42_80/0.35)] backdrop-blur-lg sm:px-6 lg:px-8"
      >
        <button
          type="button"
          class="-ml-1 rounded-md p-2 text-primary-900 hover:bg-primary-50 lg:hidden"
          aria-controls="staff-sidebar"
          :aria-expanded="menuOpen"
          @click="menuOpen = !menuOpen"
        >
          <span class="sr-only">{{ menuOpen ? 'Close menu' : 'Open menu' }}</span>
          <svg class="h-6 w-6" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M4 6h16M4 12h16M4 18h16"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
            />
          </svg>
        </button>

        <!-- The page title and description (passport flow pages) -->
        <div v-if="pageHeading" class="min-w-0" aria-hidden="true" data-header-title>
          <p class="truncate text-lg font-bold text-primary-900 sm:text-xl">
            {{ pageHeading.title }}
          </p>
          <p v-if="pageHeading.subtitle" class="hidden truncate text-xs text-muted md:block">
            {{ pageHeading.subtitle }}
          </p>
        </div>

        <!-- Profile dropdown: Change password (every role but the super admin) and Logout -->
        <div
          v-if="auth.user"
          ref="profileRoot"
          class="relative ml-auto shrink-0"
          data-profile
          @focusout="onProfileFocusOut"
          @keydown.esc="profileOpen = false"
        >
          <button
            type="button"
            class="flex max-w-[16rem] items-center gap-3 rounded-full py-1 pr-2 pl-1 text-left hover:bg-primary-50"
            :aria-expanded="profileOpen"
            aria-haspopup="menu"
            aria-controls="profile-menu"
            data-profile-toggle
            @click="profileOpen = !profileOpen"
          >
            <span
              class="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-900 text-sm font-semibold text-white"
              aria-hidden="true"
              >{{ initials }}</span
            >
            <span class="hidden min-w-0 sm:block">
              <span class="block truncate text-sm font-semibold text-primary-900">{{
                auth.user.name
              }}</span>
              <span class="block truncate text-xs text-slate-600">{{ auth.user.role_label }}</span>
            </span>
            <svg
              class="size-4 shrink-0 text-slate-500 transition-transform"
              :class="{ 'rotate-180': profileOpen }"
              viewBox="0 0 20 20"
              fill="currentColor"
              aria-hidden="true"
            >
              <path
                fill-rule="evenodd"
                d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.17l3.71-3.94a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z"
                clip-rule="evenodd"
              />
            </svg>
          </button>
          <div
            v-show="profileOpen"
            id="profile-menu"
            role="menu"
            class="absolute right-0 z-40 mt-2 w-60 overflow-hidden rounded-xl border border-stroke bg-white py-1 text-sm shadow-[0_18px_40px_-18px_rgb(0_0_100/0.4)]"
            data-profile-menu
          >
            <button
              v-if="auth.user.role !== 'super_admin'"
              type="button"
              role="menuitem"
              class="block w-full px-4 py-2.5 text-left font-medium text-ink hover:bg-primary-50"
              data-change-password-open
              @click="openChangePassword"
            >
              Change password
            </button>
            <button
              type="button"
              role="menuitem"
              class="block w-full px-4 py-2.5 text-left font-medium text-red-700 hover:bg-red-50"
              :disabled="isLoggingOut"
              data-logout
              @click="logout"
            >
              {{ isLoggingOut ? 'Logging out…' : 'Logout' }}
            </button>
          </div>
        </div>
        <button
          v-else
          type="button"
          class="btn btn-primary ml-auto shrink-0 px-4 text-sm"
          :disabled="isLoggingOut"
          @click="logout"
        >
          {{ isLoggingOut ? 'Logging out…' : 'Logout' }}
        </button>
      </header>

      <main id="main-content" tabindex="-1" class="flex-1 p-4 focus:outline-none sm:p-6 lg:p-8">
        <slot />
      </main>
      <AppToast />
      <ChangePasswordDialog v-model:open="passwordOpen" />
    </div>
  </div>
</template>
