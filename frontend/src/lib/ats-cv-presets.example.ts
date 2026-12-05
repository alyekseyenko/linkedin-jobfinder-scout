const PERSONAL = {
  name: 'Alex Example',
  title: 'Applied AI & Automation Engineer',
  email: 'alex@example.com',
  location: 'Portugal · remote',
  website: 'https://www.linkedin.com/in/example'
};

function preset(id: string, shortLabel: string, trackTitle: string) {
  return {
    id,
    shortLabel,
    trackTitle,
    targetRoles: [trackTitle],
    fileBase: 'Alex_Example_CV',
    keywords: ['Python', 'PostgreSQL', 'dbt'],
    fitNotes: 'Example preset for a public checkout. Real presets stay in ats-cv-presets.local.ts on the author machine.',
    cv: {
      personal_info: { ...PERSONAL },
      target_headline: trackTitle,
      summary: 'Engineer who ships production data and automation systems for a multi-brand group.',
      hard_skills: ['Python', 'TypeScript', 'FastAPI', 'PostgreSQL', 'dbt', 'Docker'],
      experience: [
        {
          company: 'EXAMPLE GROUP',
          role: 'Digital Transformation Lead',
          period: '2020 - Present',
          bullets: [
            'Built an operations cockpit that reads governed warehouse metrics instead of raw ERP tables.',
            'Shipped a quoting service with deterministic price tiers and document ingestion.',
            'Delivered an offline-first field app used by technicians and warehouse staff.',
            'Ran an incremental ELT pipeline from SQL Server into PostgreSQL with reconciliation checks.',
            'Operated production workflows for CRM sync, alerts, and failure monitoring.',
            'Coached operators on CRM, BI, and the daily tools after each release.'
          ]
        }
      ],
      selected_projects: [
        {
          name: 'Operations cockpit',
          impact: 'One surface for leadership metrics, inventory signals, and CRM status across the group.'
        },
        {
          name: 'Warehouse replica',
          impact: 'Incremental SQL Server to PostgreSQL sync with tests, marts, and daily reconciliation.'
        },
        {
          name: 'Field operations app',
          impact: 'Agenda, measurements, and visit close for technicians, with CRM sync after offline capture.'
        }
      ]
    }
  };
}

export const EXAMPLE_ATS_CV_PRESETS = [
  preset('applied_ai_fde', '1. Applied AI', 'Senior Applied AI Engineer'),
  preset('data_platform_analytics', '2. Data platform', 'Data Platform Engineer'),
  preset('digital_transformation_architect', '3. Transformation', 'Digital Transformation Architect'),
  preset('revops_gtm_systems', '4. Revenue systems', 'Revenue Systems Engineer')
];
