export const MEMBERSHIP_SCHEMA = 'membership-v1';
export const MEMBERSHIP_CONSENT_VERSION = '2026-11-29';
export const MEMBERSHIP_TAB = 'Заявки';

export const membershipFields = {
  name: { label: 'Имя', max: 100 },
  last_name: { label: 'Фамилия', max: 100 },
  birth_year: { label: 'Год рождения', max: 4 },
  education: { label: 'Образование', max: 400 },
  role: { label: 'Текущая роль', max: 240 },
  bio: { label: 'Краткое био', max: 1200 },
  expectations: { label: 'Что ищет в сообществе', max: 1200 },
  contribution: { label: 'Что может предложить участникам', max: 1200 },
  referred_by: { label: 'Кто рекомендовал', max: 200 }
};

export const membershipHeaders = [
  'Номер заявки',
  'Отправлено (UTC)',
  ...Object.values(membershipFields).map(field => field.label),
  'Контакт',
  'Согласие',
  'Версия согласия'
];

export function validateMembership(fields) {
  for (const [name, { label }] of Object.entries(membershipFields)) {
    if (name !== 'referred_by' && !fields[name]) throw new Error('Заполни поле «' + label + '».');
  }
  const birthYear = Number(fields.birth_year);
  if (!/^[0-9]{4}$/.test(fields.birth_year) || birthYear < 1900 || birthYear > new Date().getUTCFullYear()) {
    throw new Error('Укажи год рождения четырьмя цифрами.');
  }
}

export function membershipRow(lead) {
  const { fields } = lead;
  const submittedAt = Date.parse(lead.created_at) / 86_400_000 + 25_569;
  return [
    lead.id,
    submittedAt,
    ...Object.keys(membershipFields).map(name => name === 'birth_year' ? Number(fields[name]) : fields[name]),
    fields.email || fields.contact,
    true,
    lead.consent_version
  ];
}
