// The server returns only validated, explicitly configured public destinations.
try {
  const response = await fetch('/api/contact');
  if (!response.ok) throw new Error('Contact options unavailable');
  const { links } = await response.json();
  if (links.length) {
    for (const list of document.querySelectorAll('[data-contact-links]')) {
      for (const { label, href } of links) {
        const li = document.createElement('li');
        const link = document.createElement('a');
        link.textContent = label;
        link.href = href;
        if (href.startsWith('https://')) {
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.setAttribute('aria-label', label + ' (opens in a new tab)');
        }
        li.append(link);
        list.append(li);
      }
      list.hidden = false;
    }
    document.querySelector('#contact-fallback').hidden = true;
  }
} catch {
  // Keep the quote-form option available if configuration cannot be loaded.
}
