// Only these public destinations can be published by the contact endpoint.
function social(value, hosts) {
  if (typeof value !== 'string' || value.length > 500 ||
      !/^https:\/\//i.test(value.trim()) || /[\\\x00-\x20\x7f]/.test(value.trim())) return null;
  try {
    const url = new URL(value.trim());
    if (!hosts.includes(url.hostname) || url.username || url.password || url.port ||
        !/^\/[a-zA-Z0-9._-]+\/?$/.test(url.pathname)) return null;
    // Only direct profile/page links; exclude arbitrary queries and fragments.
    if (url.pathname.toLowerCase() === '/profile.php' && url.hostname.endsWith('facebook.com')) {
      const id = url.searchParams.get('id');
      if (!/^\d{1,30}$/.test(id ?? '')) return null;
      url.search = '?id=' + id;
    } else {
      url.search = '';
    }
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

export function publicContact(env = {}) {
  const number = (env.CONTACT_WHATSAPP || '').trim();
  const email = (env.CONTACT_EMAIL || '').trim();
  const candidates = [
    ['WhatsApp', /^\+?[1-9]\d{7,14}$/.test(number) ? 'https://wa.me/' + number.replace(/^\+/, '') : null],
    ['Instagram', social(env.CONTACT_INSTAGRAM, ['instagram.com', 'www.instagram.com'])],
    ['Facebook', social(env.CONTACT_FACEBOOK, ['facebook.com', 'www.facebook.com'])],
    ['Email', email.length <= 254 && /^[a-zA-Z0-9._+-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(email) ? 'mailto:' + email : null]
  ];
  return candidates.filter(([, href]) => href).map(([label, href]) => ({ label, href }));
}
