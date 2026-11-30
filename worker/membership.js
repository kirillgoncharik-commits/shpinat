export const MEMBERSHIP_SCHEMA = 'membership-v2';
export const LEGACY_MEMBERSHIP_SCHEMA = 'membership-v1';
export const MEMBERSHIP_CONSENT_VERSION = '2026-11-30';
export const LEGACY_MEMBERSHIP_CONSENT_VERSION = '2026-11-29';
export const MEMBERSHIP_TAB = 'Заявки';

export const membershipFields = {
  name: { label: 'Имя', max: 100 },
  last_name: { label: 'Фамилия', max: 100 },
  birth_year: { label: 'Год рождения', max: 4 },
  location: { label: 'Город и страна проживания', max: 200 },
  email: { label: 'Email', max: 254 },
  telegram: { label: 'Telegram', max: 160 },
  education: { label: 'Образование', max: 600 },
  role: { label: 'Текущая профессиональная роль', max: 240 },
  bio: { label: 'Краткая биография', max: 1800 },
  expectations: { label: 'Что ищет в сообществе', max: 1800 },
  contribution: { label: 'Что может дать сообществу', max: 1800 },
  referred_by: { label: 'Кто порекомендовал', max: 200 }
};

export const legacyMembershipFields = {
  name: { label: 'Имя', max: 100 },
  last_name: { label: 'Фамилия', max: 100 },
  birth_year: { label: 'Год рождения', max: 4 },
  education: { label: 'Образование', max: 400 },
  role: { label: 'Текущая роль', max: 240 },
  bio: { label: 'Краткое био', max: 1200 },
  expectations: { label: 'Что ищет в сообществе', max: 1200 },
  contribution: { label: 'Что может предложить участникам', max: 1200 },
  referred_by: { label: 'Кто рекомендовал', max: 200 },
  email: { label: 'Email', max: 254 },
  contact: { label: 'Другой контакт', max: 160 }
};

export const membershipHeaders = [
  'Номер заявки',
  'Отправлено (UTC)',
  ...Object.values(membershipFields).map(field => field.label),
  'Согласие',
  'Версия согласия'
];

export function membershipSchema(value) {
  return value === MEMBERSHIP_SCHEMA || value === LEGACY_MEMBERSHIP_SCHEMA;
}

export function fieldsForSchema(schema) {
  return schema === LEGACY_MEMBERSHIP_SCHEMA ? legacyMembershipFields : membershipFields;
}

export function consentVersionForSchema(schema) {
  return schema === LEGACY_MEMBERSHIP_SCHEMA ? LEGACY_MEMBERSHIP_CONSENT_VERSION : MEMBERSHIP_CONSENT_VERSION;
}

export function validateMembership(fields, schema) {
  const required = schema === LEGACY_MEMBERSHIP_SCHEMA
    ? Object.keys(legacyMembershipFields).filter(name => !['referred_by', 'email', 'contact'].includes(name))
    : Object.keys(membershipFields).filter(name => name !== 'referred_by');
  for (const name of required) {
    if (!fields[name]) throw new Error('Заполни поле «' + fieldsForSchema(schema)[name].label + '».');
  }
  if (schema === LEGACY_MEMBERSHIP_SCHEMA && !fields.email && !fields.contact) {
    throw new Error('Укажи email или другой контакт.');
  }
  const birthYear = Number(fields.birth_year);
  if (!/^[0-9]{4}$/.test(fields.birth_year) || birthYear < 1900 || birthYear > new Date().getUTCFullYear()) {
    throw new Error('Укажи год рождения четырьмя цифрами.');
  }
}

export function membershipRow(lead) {
  const { fields } = lead;
  const legacy = lead.form_schema === LEGACY_MEMBERSHIP_SCHEMA;
  const legacyContactIsEmail = legacy && !fields.email && /^[^\s@<>\r\n]+@[^\s@<>\r\n]+\.[^\s@<>\r\n]+$/.test(fields.contact || '');
  const values = legacy ? {
    ...fields,
    location: '',
    email: fields.email || (legacyContactIsEmail ? fields.contact : ''),
    telegram: legacyContactIsEmail ? '' : fields.contact || ''
  } : fields;
  const submittedAt = Date.parse(lead.created_at) / 86_400_000 + 25_569;
  return [
    lead.id,
    submittedAt,
    ...Object.keys(membershipFields).map(name => name === 'birth_year' ? Number(values[name]) : values[name] || ''),
    true,
    lead.consent_version
  ];
}
