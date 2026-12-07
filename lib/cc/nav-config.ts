/** Single source of truth for Command Center navigation. Hiding a link is a convenience only: every page and action re-checks permission. */
const B = '/command-center';
export type NavItem = [label: string, href: string, resource: string | null];
export const NAV_GROUPS: { title: string; items: NavItem[] }[] = [
  { title: 'Overview', items: [['Dashboard', B, 'dashboard'], ['My work', `${B}/work`, null], ['Inbox', `${B}/notifications`, null]] },
  { title: 'Operations', items: [['Requests', `${B}/workflow`, null], ['Departments', `${B}/departments`, null], ['Workflow templates', `${B}/workflow/templates`, 'workflow']] },
  { title: 'Corporate', items: [['Structure', `${B}/corporate`, 'org'], ['Leadership', `${B}/corporate/leadership`, 'leadership'], ['Website content', `${B}/cms`, 'cms'], ['Publications', `${B}/publications`, 'media']] },
  { title: 'Finance', items: [['Ledger', `${B}/finance`, 'finance'], ['Receivables and payables', `${B}/finance/ap-ar`, 'finance'], ['Invoices', `${B}/finance/invoices`, 'finance'], ['Budgets', `${B}/finance/budgets`, 'finance'], ['Vendors', `${B}/finance/vendors`, 'finance'], ['Approvals', `${B}/approvals`, 'finance'], ['Currency and consolidation', `${B}/finance/fx`, 'fx'], ['Banking', `${B}/banking`, 'banking']] },
  { title: 'Product and engineering', items: [['Products', `${B}/products`, 'products'], ['Projects', `${B}/projects`, 'projects'], ['Releases and deployments', `${B}/engineering`, 'engineering'], ['Incidents', `${B}/engineering/incidents`, 'engineering'], ['Technical docs', `${B}/engineering/docs`, 'engineering']] },
  { title: 'People', items: [['Directory', `${B}/hr`, 'hr'], ['Recruitment', `${B}/hr/recruitment`, 'hr'], ['Leave', `${B}/hr/leave`, 'hr']] },
  { title: 'Growth and marketing', items: [['Companies and contacts', `${B}/crm`, 'crm'], ['Sales pipeline', `${B}/crm/pipeline`, 'crm'], ['Partnerships', `${B}/crm/partnerships`, 'crm'], ['Business inquiries', `${B}/crm/inquiries`, 'crm'], ['Campaigns', `${B}/marketing`, 'marketing'], ['Media', `${B}/media`, 'media']] },
  { title: 'Legal', items: [['Documents', `${B}/legal`, 'legal']] },
  { title: 'Customers', items: [['Support requests', `${B}/support`, 'support']] },
  { title: 'Administration', items: [['Access and team', `${B}/team`, 'team'], ['Reports', `${B}/reports`, 'reports'], ['Audit log', `${B}/security`, 'audit']] },
];
