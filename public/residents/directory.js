'use strict';

const directory = document.querySelector('[data-directory]');
const empty = directory.querySelector('[data-directory-empty]');
const controls = directory.querySelector('[data-directory-controls]');
const search = directory.querySelector('[data-directory-search]');
const cohortField = directory.querySelector('[data-directory-cohort]');
const cohort = cohortField.querySelector('select');
const status = directory.querySelector('[data-directory-status]');
const list = directory.querySelector('[data-directory-list]');
const template = directory.querySelector('[data-profile-template]');
const normalize = value => value.toLocaleLowerCase('ru').replaceAll('ё', 'е');
const string = value => typeof value === 'string' ? value.trim() : '';

function publicWebsite(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch {}
  return '';
}

function profileCard(profile) {
  const card = template.content.cloneNode(true);
  const content = {
    name: profile.name,
    role: [profile.role, profile.project].filter(Boolean).join(' · '),
    bio: profile.bio,
    expertise: profile.expertise.join(', '),
    cohort: profile.cohort
  };
  for (const [key, value] of Object.entries(content)) {
    const element = card.querySelector('[data-profile-' + key + ']');
    element.textContent = value;
    element.hidden = !value;
  }
  const photo = card.querySelector('.profile-photo');
  if (profile.photo && /^\/assets\/[a-z0-9/_-]+\.(?:jpg|jpeg|webp|png|avif)$/i.test(profile.photo)) {
    photo.src = profile.photo;
    photo.hidden = false;
  }
  const link = card.querySelector('[data-profile-link]');
  const website = publicWebsite(profile.website);
  if (website) {
    link.href = website;
    link.setAttribute('aria-label', 'Подробнее о работе. ' + profile.name);
  } else {
    link.hidden = true;
  }
  return card;
}

fetch('/residents/profiles.json').then(response => {
  if (!response.ok) throw new Error('Directory request failed');
  return response.json();
}).then(records => {
  const profiles = records.filter(record => string(record?.name)).map(record => ({
    name: string(record.name),
    role: string(record.role),
    project: string(record.project),
    bio: string(record.bio),
    expertise: Array.isArray(record.expertise) ? record.expertise.map(string).filter(Boolean) : [],
    cohort: string(record.cohort),
    photo: string(record.photo),
    website: string(record.website)
  }));
  if (!profiles.length) return;

  empty.hidden = true;
  controls.hidden = false;
  const cohorts = [...new Set(profiles.map(profile => profile.cohort).filter(Boolean))];
  if (cohorts.length > 1) {
    cohortField.hidden = false;
    for (const name of cohorts) cohort.add(new Option(name, name));
  }

  function render() {
    const terms = normalize(search.value.trim()).split(/\s+/).filter(Boolean);
    const filtered = profiles.filter(profile => {
      if (cohort.value && profile.cohort !== cohort.value) return false;
      const haystack = normalize([profile.name, profile.role, profile.project, profile.bio, ...profile.expertise].join(' '));
      return terms.every(term => haystack.includes(term));
    });
    list.replaceChildren(...filtered.map(profileCard));
    status.hidden = false;
    status.textContent = filtered.length ? 'Найдено ' + filtered.length : 'По этому запросу никто не найден.';
  }

  search.addEventListener('input', render);
  cohort.addEventListener('change', render);
  render();
}).catch(() => {
  empty.hidden = true;
  status.hidden = false;
  status.textContent = 'Каталог временно недоступен. Попробуй обновить страницу.';
});
