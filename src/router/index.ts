import { createRouter, createWebHistory } from 'vue-router'
import HomeView from '@/views/HomeView.vue'
import { prefersReducedMotion } from '@/lib/scroll'
import { PASSPORT_ROLES, ROLES, USER_MANAGER_ROLES, homeRouteFor } from '@/lib/roles'
import { ACCOUNTS_ROLES, APPROVALS_ROLES } from '@/lib/accounts'
import { REPORT_ROLES } from '@/lib/companyReport'
import { SETTINGS_PAGES, SETTINGS_SECTION_ROLES } from '@/lib/settingsPages'
import { useAuthStore } from '@/stores/auth'
import type { PermissionKey } from '@/lib/permissions'
import { authGuard } from '@/router/guard'
import { SITE_NAME, staffTitle } from '@/lib/pageTitle'
import type { Role } from '@/types/auth'
import { PASSPORT_TABS, PAYMENT_TABS } from '@/lib/reportTabs'

declare module 'vue-router' {
  interface RouteMeta {
    title?: string
    /** Which layout App.vue renders around the page. Defaults to the public layout. */
    layout?: 'public' | 'staff' | 'print'
    requiresAuth?: boolean
    /** Only for guests (logged-in users are sent to their home). */
    guestOnly?: boolean
    /** Work area the page belongs to; see canAccessArea() in src/lib/roles.ts. */
    area?: Role
    /** Exact roles allowed (checked in addition to `area`). */
    roles?: readonly Role[]
    /** The page's key on Settings → Permissions (who may open it is set there). */
    permission?: PermissionKey
  }
}

const siteName = SITE_NAME

const AreaDashboardView = () => import('@/views/staff/AreaDashboardView.vue')

/** One dashboard per role at /staff/<slug>; only that role may open it. */
function areaRoute(role: Role) {
  const { slug, routeName, label } = ROLES[role]
  return {
    path: slug,
    name: routeName,
    component: AreaDashboardView,
    meta: { area: role, roles: [role], title: staffTitle(`${label} dashboard`) },
  }
}

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      name: 'home',
      component: HomeView,
      meta: { title: `${siteName} | Trade, Construction and Development` },
    },
    {
      path: '/login',
      name: 'login',
      component: () => import('@/views/LoginView.vue'),
      meta: { title: `Login | ${siteName}`, guestOnly: true },
    },
    {
      path: '/staff',
      meta: { requiresAuth: true, layout: 'staff' },
      children: [
        {
          path: '',
          name: 'staff',
          redirect: () => {
            const user = useAuthStore().user
            return user ? homeRouteFor(user.role) : { name: 'login' }
          },
        },
        areaRoute('super_admin'),
        areaRoute('admin'),
        areaRoute('data_entry'),
        areaRoute('accounts_head'),
        areaRoute('operation_head'),
        areaRoute('accounts'),
        {
          // Admins manage heads, accounts and data entry users; the accounts head, accounts
          // users; the operations head, data entry users.
          path: 'admin/users',
          name: 'staff-users',
          component: () => import('@/views/staff/UsersView.vue'),
          meta: { roles: USER_MANAGER_ROLES, title: staffTitle('Users') },
        },
        {
          // Companies management (create, edit, deactivate, delete): the operations head only.
          path: 'admin/companies',
          name: 'admin-companies',
          component: () => import('@/views/admin/CompaniesAdminView.vue'),
          meta: { permission: 'manage.companies', title: staffTitle('Companies') },
        },
        {
          // References management, the same way as companies: the operations head only.
          path: 'admin/references',
          name: 'admin-references',
          component: () => import('@/views/admin/ReferencesAdminView.vue'),
          meta: { permission: 'manage.references', title: staffTitle('References') },
        },
        {
          // Medical centres, the same way: the operations head only.
          path: 'admin/medical-centers',
          name: 'admin-medical-centers',
          component: () => import('@/views/admin/MedicalCentersAdminView.vue'),
          meta: { permission: 'manage.medical_centers', title: staffTitle('Medical Centers') },
        },
        {
          // recruitment agents (add, edit, deactivate) and Agent Approvals: the operations head.
          path: 'agents',
          name: 'recruitment-agents',
          component: () => import('@/views/agents/RecruitmentAgentsView.vue'),
          meta: { permission: 'agents.list', title: staffTitle('Recruitment Agents') },
        },
        {
          path: 'agents/approvals',
          name: 'agent-approvals',
          component: () => import('@/views/agents/AgentApprovalsView.vue'),
          meta: {
            permission: 'agents.approvals',
            title: staffTitle('Recruitment Agent Approvals'),
          },
        },
        {
          // Does a passport moved to another agent still count for the old one: the accounts head.
          path: 'agents/changes',
          name: 'agent-changes',
          component: () => import('@/views/agents/AgentChangesView.vue'),
          meta: { permission: 'agents.changes', title: staffTitle('Recruitment Agent Changes') },
        },
        {
          path: 'forbidden',
          name: 'forbidden',
          component: () => import('@/views/staff/ForbiddenView.vue'),
          meta: { title: staffTitle('Access denied') },
        },
      ],
    },
    {
      // A processing agent group's medical list (user, 2026-12-13), in a page of its own
      // without the staff menu: ?agent=0 prints it without the agent's name.
      path: '/data-entry/agent-groups/:id(\\d+)/print',
      name: 'agent-group-print',
      component: () => import('@/views/agents/AgentGroupPrintView.vue'),
      meta: {
        requiresAuth: true,
        layout: 'print',
        area: 'data_entry',
        roles: PASSPORT_ROLES,
        title: staffTitle('Medical list'),
      },
    },
    {
      // Passport entry, medical and every workflow step (Add Passport to Flight): the data
      // entry team and its operations head. Admins see the passports through the reports.
      path: '/data-entry',
      meta: {
        requiresAuth: true,
        layout: 'staff',
        area: 'data_entry',
        roles: PASSPORT_ROLES,
      },
      children: [
        { path: '', redirect: { name: 'passports' } },
        {
          path: 'passports',
          name: 'passports',
          component: () => import('@/views/PassportListView.vue'),
          meta: { permission: 'flow.entry_list', title: staffTitle('Passport Entry List') },
        },
        {
          // Every processing agent group (user, 2026-12-14), to reprint an old medical list.
          path: 'agent-groups',
          name: 'agent-groups',
          component: () => import('@/views/agents/AgentGroupsView.vue'),
          meta: { title: staffTitle('Medical Groups') },
        },
        {
          // One group's passports and where each is now; tick to send back (user, 2026-12-26).
          path: 'agent-groups/:id(\\d+)',
          name: 'agent-group',
          component: () => import('@/views/agents/AgentGroupView.vue'),
          meta: { title: staffTitle('Medical Group') },
        },
        {
          path: 'passports/new',
          name: 'passport-new',
          component: () => import('@/views/PassportFormView.vue'),
          meta: { permission: 'flow.add_passport', title: staffTitle('Add passport') },
        },
        {
          // All Passports moved under /reports (accounts may read it); keep old links working.
          path: 'all-passports',
          redirect: (to) => ({ name: 'all-passports', query: to.query }),
        },
        {
          path: 'passports/:id(\\d+)',
          name: 'passport-detail',
          component: () => import('@/views/PassportDetailView.vue'),
          meta: { title: staffTitle('Passport') },
        },
        {
          // Old links: /process[?tab=<step>|completed] and /process/<step> open the step pages.
          path: 'process',
          redirect: (to) => {
            const tab = typeof to.query.tab === 'string' ? to.query.tab : ''
            if (tab === 'completed')
              return { name: 'step-page', params: { step: 'flight' }, query: { tab } }
            // `query: {}`: the old ?tab= is not carried over to the step page.
            return {
              name: 'step-page',
              params: { step: /^[a-z_]+$/.test(tab) ? tab : 'calling' },
              query: {},
            }
          },
        },
        {
          path: 'process/:step([a-z_]+)',
          redirect: (to) => ({
            name: 'step-page',
            params: { step: to.params.step },
            query: to.query,
          }),
        },
        {
          // One page per workflow step (/calling, /visa, …), like /medical. The step key comes
          // from the config; fixed paths (passports, medical, …) always win over this one.
          // The page sets its own title from the step's label.
          path: ':step([a-z_]+)',
          name: 'step-page',
          component: () => import('@/views/StepListPage.vue'),
        },
        {
          path: 'medical',
          name: 'medical',
          component: () => import('@/views/MedicalView.vue'),
          meta: { permission: 'flow.medical', title: staffTitle('Medical') },
        },
        {
          // Unfit passports are a tab of the Medical page; keep old links working.
          path: 'unfit',
          name: 'unfit',
          redirect: (to) => ({ name: 'medical', query: { ...to.query, tab: 'unfit' } }),
        },
        {
          path: 'passports/:id(\\d+)/edit',
          name: 'passport-edit',
          component: () => import('@/views/PassportFormView.vue'),
          meta: { title: staffTitle('Edit passport') },
        },
      ],
    },
    {
      // Read-only reports (Company, Reference, All Passports): every staff role.
      path: '/reports',
      meta: { requiresAuth: true, layout: 'staff', roles: REPORT_ROLES },
      children: [
        { path: '', redirect: { name: 'companies' } },
        {
          // The read-only All Passports overview.
          path: 'passports',
          name: 'all-passports',
          component: () => import('@/views/AllPassportsView.vue'),
          meta: { permission: 'report.all_passports', title: staffTitle('All passports') },
        },
        {
          // Passports handed back to their owners (undo: the operations head).
          path: 'returned-passports',
          name: 'returned-passports',
          component: () => import('@/views/ReturnedPassportsView.vue'),
          meta: {
            permission: 'report.returned_passports',
            title: staffTitle('Returned passports'),
          },
        },
        {
          // Passport Report (user, 2026-12-21): Company, Reference and Processing Agent reports
          // as tabs. Each keeps its address and its permission.
          path: '',
          component: () => import('@/views/ReportTabsLayout.vue'),
          props: { label: 'Passport report', tabs: PASSPORT_TABS },
          children: [
            {
              path: 'companies',
              name: 'companies',
              component: () => import('@/views/CompaniesView.vue'),
              meta: { permission: 'report.companies', title: staffTitle('Company report') },
            },
            {
              // Reference-wise report: like the company report, without quota or balance.
              path: 'references',
              name: 'reference-report',
              component: () => import('@/views/ReferenceReportView.vue'),
              meta: { permission: 'report.references', title: staffTitle('Reference report') },
            },
            {
              // Passport counts per agent (no money).
              path: '/staff/agents/report',
              name: 'agent-report',
              component: () => import('@/views/agents/AgentReportView.vue'),
              meta: { permission: 'report.agents', title: staffTitle('Processing Agent Report') },
            },
          ],
        },
        {
          path: 'companies/:id(\\d+)',
          name: 'company-report',
          component: () => import('@/views/CompanyView.vue'),
          meta: { permission: 'report.companies', title: staffTitle('Company') },
        },
        {
          path: 'references/:id(\\d+)',
          name: 'reference-report-detail',
          component: () => import('@/views/ReferenceView.vue'),
          meta: { permission: 'report.references', title: staffTitle('Reference') },
        },
      ],
    },
    {
      // Payment Report: one page with five tabs (user, 2026-12-19). Each tab keeps its own
      // permission; the two agent tabs keep their addresses.
      path: '/payment-report',
      component: () => import('@/views/ReportTabsLayout.vue'),
      props: { label: 'Payment report', tabs: PAYMENT_TABS, wide: ['payment-report-steps'] },
      meta: { requiresAuth: true, layout: 'staff' },
      children: [
        {
          // Received, paid and remaining by cash, bank and mobile banking in a date range.
          path: '',
          name: 'payment-report',
          component: () => import('@/views/accounts/PaymentSummaryView.vue'),
          meta: { permission: 'report.payment', title: staffTitle('Payment report') },
        },
        {
          // Summary's second page: the monthly Receipts & Payments Account sheet with its
          // notes (user, 2026-12-22).
          path: 'receipt-payment',
          name: 'payment-report-receipt-payment',
          component: () => import('@/views/accounts/ReceiptPaymentView.vue'),
          meta: {
            permission: 'report.payment',
            title: staffTitle('Receipts & Payments Account'),
          },
        },
        {
          // Step payments by reference and company, like the agent sheet (user, 2026-12-10).
          path: 'steps',
          name: 'payment-report-steps',
          component: () => import('@/views/accounts/StepDuesView.vue'),
          meta: {
            permission: 'report.payment',
            title: staffTitle('Passport Step Payment Report'),
          },
        },
        {
          // Each reference's passports, payments and due, by company, with its receipts.
          path: 'passports',
          name: 'payment-report-passports',
          component: () => import('@/views/accounts/PaymentReportView.vue'),
          meta: { permission: 'report.payment', title: staffTitle('Payment report') },
        },
        {
          // What the company paid each recruitment agent (part payments; no rate, no due).
          path: '/accounts/agents',
          name: 'accounts-agent-payments',
          component: () => import('@/views/agents/AgentPaymentsView.vue'),
          meta: {
            permission: 'accounts.agent_payments',
            title: staffTitle('Processing Agent Payments'),
          },
        },
        {
          path: '/accounts/malaysia-agent-payments',
          name: 'accounts-malaysia-agent-payments',
          component: () => import('@/views/malaysiaAgents/MalaysiaAgentPaymentsView.vue'),
          meta: {
            permission: 'accounts.malaysia_agent_payments',
            title: staffTitle('Malaysia Agent Payments'),
          },
        },
      ],
    },
    // Standard rates are on Party Rates now; keep old links working.
    { path: '/payment-report/rates', redirect: { name: 'accounts-party-rates' } },
    {
      // A party clearance letter and a payment move (user, 2026-12-10), in a page of their own:
      // the accounts team, and the approvers (the super admin and admins have no /accounts
      // pages). The API decides who may open them.
      path: '/settlement',
      meta: { requiresAuth: true, layout: 'print', roles: APPROVALS_ROLES },
      children: [
        {
          path: 'clearances/:id(\\d+)',
          name: 'settlement-clearance',
          component: () => import('@/views/accounts/ClearancePrintView.vue'),
          meta: { title: staffTitle('Clearance letter') },
        },
        {
          path: 'payment-moves/:id(\\d+)',
          name: 'settlement-move',
          component: () => import('@/views/accounts/PaymentMovePrintView.vue'),
          meta: { title: staffTitle('Payment move') },
        },
      ],
    },
    {
      // One agent's ledger (the list is a Payment Report tab, above). Read-only: Settings →
      // Permissions decides, so the admin and the super admin open it too, outside the accounts
      // team's /accounts section.
      path: '/accounts/agents',
      meta: { requiresAuth: true, layout: 'staff' },
      children: [
        {
          path: ':id(\\d+)',
          name: 'accounts-agent-ledger',
          component: () => import('@/views/agents/AgentLedgerView.vue'),
          meta: {
            permission: 'accounts.agent_payments',
            title: staffTitle('Recruitment Agent ledger'),
          },
        },
      ],
    },
    {
      // One Malaysia agent's ledger (the list is a Payment Report tab). Read-only: Settings →
      // Permissions decides, so the admin and the super admin open it too.
      path: '/accounts/malaysia-agent-payments',
      meta: { requiresAuth: true, layout: 'staff' },
      children: [
        {
          path: ':id(\\d+)',
          name: 'accounts-malaysia-agent-ledger',
          component: () => import('@/views/malaysiaAgents/MalaysiaAgentLedgerView.vue'),
          meta: {
            permission: 'accounts.malaysia_agent_payments',
            title: staffTitle('Malaysia Agent ledger'),
          },
        },
      ],
    },
    {
      // Accounts: parties / owners with their ledgers, and cash management, for the accounts
      // team (deleting parties and the opening balance: the accounts head). Admins only open
      // the Approvals page.
      path: '/accounts',
      meta: { requiresAuth: true, layout: 'staff', roles: ACCOUNTS_ROLES },
      children: [
        { path: '', redirect: { name: 'accounts-parties' } },
        {
          path: 'parties',
          name: 'accounts-parties',
          component: () => import('@/views/accounts/PartiesView.vue'),
          meta: { permission: 'accounts.parties', title: staffTitle('Party / Owner') },
        },
        {
          // Passport prices (companies' standard rates and parties' own): the accounts head only.
          path: 'party-rates',
          name: 'accounts-party-rates',
          component: () => import('@/views/accounts/PartyRatesView.vue'),
          meta: { permission: 'accounts.party_rates', title: staffTitle('Party rates') },
        },
        // Standard rates are on Party Rates now.
        { path: 'standard-rates', redirect: { name: 'accounts-party-rates' } },
        {
          // One receipt's print view (money receipt), without the staff menu.
          path: 'cash-receipts/:id(\\d+)/print',
          name: 'accounts-cash-receipt-print',
          component: () => import('@/views/accounts/CashReceiptPrintView.vue'),
          meta: {
            layout: 'print',
            permission: 'accounts.cash',
            title: staffTitle('Money receipt'),
          },
        },
        {
          // One payment's print view (payment voucher), without the staff menu.
          path: 'cash-payments/:id(\\d+)/print',
          name: 'accounts-cash-payment-print',
          component: () => import('@/views/accounts/CashPaymentPrintView.vue'),
          meta: {
            layout: 'print',
            permission: 'accounts.cash',
            title: staffTitle('Payment voucher'),
          },
        },
        {
          // One deposit or withdrawal's print view (voucher), without the staff menu.
          path: 'cash-transfers/:id(\\d+)/print',
          name: 'accounts-cash-transfer-print',
          component: () => import('@/views/accounts/CashTransferPrintView.vue'),
          meta: {
            layout: 'print',
            permission: 'accounts.cash',
            title: staffTitle('Deposit / withdrawal voucher'),
          },
        },
        {
          // The page sets its own title from the party.
          path: 'parties/:id(\\d+)',
          name: 'accounts-party-ledger',
          component: () => import('@/views/accounts/PartyLedgerView.vue'),
          meta: { permission: 'accounts.parties', title: staffTitle('Party ledger') },
        },
        {
          // Owners' capital and their loans, each open until fully repaid.
          path: 'owner-loans',
          name: 'accounts-owner-loans',
          component: () => import('@/views/accounts/OwnerLoansView.vue'),
          meta: { permission: 'accounts.owner_loans', title: staffTitle('Owner loans') },
        },
        {
          // The Malaysia agents the company pays (add, edit, deactivate; never deleted).
          path: 'malaysia-agents',
          name: 'accounts-malaysia-agents',
          component: () => import('@/views/malaysiaAgents/MalaysiaAgentsView.vue'),
          meta: { permission: 'accounts.malaysia_agents', title: staffTitle('Malaysia Agents') },
        },
        {
          // Our bank accounts (user, 2026-12-14): picked on bank payments and receipts.
          path: 'bank-accounts',
          name: 'accounts-bank-accounts',
          component: () => import('@/views/bankAccounts/BankAccountsView.vue'),
          meta: { permission: 'accounts.bank_accounts', title: staffTitle('Bank Accounts') },
        },
        {
          // What expenses are spent on (user, 2026-12-14): the accounts head's list.
          path: 'expense-types',
          name: 'accounts-expense-types',
          component: () => import('@/views/expenseTypes/ExpenseTypesView.vue'),
          meta: { permission: 'accounts.expense_types', title: staffTitle('Expense Types') },
        },
        {
          // One account's ledger: money in, money out, running and final balance.
          path: 'bank-accounts/:id(\\d+)',
          name: 'accounts-bank-account-ledger',
          component: () => import('@/views/bankAccounts/BankAccountLedgerView.vue'),
          meta: { permission: 'accounts.bank_accounts', title: staffTitle('Bank account ledger') },
        },
        {
          // An outside bank account we dealt with (not ours): money from it and to it.
          path: 'bank-accounts/outside/:number([0-9A-Za-z-]+)',
          name: 'accounts-outside-bank-ledger',
          component: () => import('@/views/bankAccounts/BankAccountLedgerView.vue'),
          meta: { permission: 'accounts.bank_accounts', title: staffTitle('Other bank ledger') },
        },
        {
          // Entries waiting for approval (and returned ones); approvers approve here.
          path: 'approvals',
          name: 'accounts-approvals',
          component: () => import('@/views/accounts/ApprovalsView.vue'),
          meta: {
            roles: APPROVALS_ROLES,
            permission: 'accounts.approvals',
            title: staffTitle('Approvals'),
          },
        },
        {
          // Cash management: the layout shows today's cash in hand and the tabs.
          path: 'cash',
          component: () => import('@/views/accounts/CashLayout.vue'),
          children: [
            { path: '', redirect: { name: 'accounts-cash-summary' } },
            {
              // Counts per kind and the money today (user, 2026-12-24), for the accounts team.
              path: 'summary',
              name: 'accounts-cash-summary',
              component: () => import('@/views/accounts/CashSummaryView.vue'),
              meta: { permission: 'accounts.cash', title: staffTitle('Cash Summary') },
            },
            {
              path: 'book',
              name: 'accounts-cash-book',
              component: () => import('@/views/accounts/CashBookView.vue'),
              meta: { permission: 'accounts.cash', title: staffTitle('Cash Book') },
            },
            {
              path: 'receive',
              name: 'accounts-cash-receipts',
              component: () => import('@/views/accounts/CashReceiptsView.vue'),
              meta: { permission: 'accounts.cash', title: staffTitle('Cash Receive') },
            },
            {
              path: 'payment',
              name: 'accounts-cash-payments',
              component: () => import('@/views/accounts/CashPaymentsView.vue'),
              meta: { permission: 'accounts.cash', title: staffTitle('Cash Payment') },
            },
            {
              path: 'transfer',
              name: 'accounts-cash-transfers',
              component: () => import('@/views/accounts/CashTransfersView.vue'),
              meta: { permission: 'accounts.cash', title: staffTitle('Deposit / Withdrawal') },
            },
            {
              // What the company spent: expense payments and approved owner loan bills.
              path: 'expenses',
              name: 'accounts-expenses',
              component: () => import('@/views/accounts/ExpensesView.vue'),
              meta: { permission: 'accounts.cash', title: staffTitle('Expenses') },
            },
          ],
        },
      ],
    },
    {
      // Settings section. Its pages come from SETTINGS_PAGES (src/lib/settingsPages.ts).
      path: '/admin/settings',
      component: () => import('@/views/admin/SettingsLayout.vue'),
      meta: { requiresAuth: true, layout: 'staff', roles: SETTINGS_SECTION_ROLES },
      children: [
        {
          path: '',
          name: 'settings',
          component: () => import('@/views/admin/SettingsIndexView.vue'),
          meta: { title: staffTitle('Settings') },
        },
        ...SETTINGS_PAGES.map((page) => ({
          path: page.path,
          name: page.name,
          component: page.component,
          meta: { roles: page.roles, title: staffTitle(`${page.label} | Settings`) },
        })),
      ],
    },
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      component: () => import('@/views/NotFoundView.vue'),
      meta: { title: `Page not found | ${siteName}` },
    },
  ],
  scrollBehavior(to, _from, savedPosition) {
    if (savedPosition) return savedPosition
    if (to.hash) return { el: to.hash, behavior: prefersReducedMotion() ? 'auto' : 'smooth' }
    return { top: 0 }
  },
})

router.beforeEach(authGuard)

router.afterEach((to) => {
  document.title = typeof to.meta.title === 'string' ? to.meta.title : siteName
})

export default router
