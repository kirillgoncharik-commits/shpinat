'use strict';

const page = document.querySelector('[data-directory-page]');
const directory = document.querySelector('[data-directory]');
const list = directory.querySelector('[data-directory-list]');
const template = directory.querySelector('[data-profile-template]');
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
    role: profile.role,
    bio: profile.bio
  };
  for (const [key, value] of Object.entries(content)) {
    const element = card.querySelector('[data-profile-' + key + ']');
    element.textContent = value;
    element.hidden = !value;
  }
  const photo = card.querySelector('.profile-photo');
  if (profile.photo && /^\/assets\/[a-z0-9/_-]+\.(?:jpg|jpeg|webp|png|avif)$/i.test(profile.photo)) {
    photo.src = profile.photo;
    photo.alt = profile.name;
    photo.hidden = false;
  }
  const link = card.querySelector('[data-profile-link]');
  const profileURL = publicWebsite(profile.profile_url);
  if (profileURL) {
    link.href = profileURL;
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
    bio: string(record.bio),
    photo: string(record.photo),
    profile_url: string(record.profile_url)
  }));
  if (!profiles.length) return;
  list.replaceChildren(...profiles.map(profileCard));
  page.hidden = false;
}).catch(() => {});
