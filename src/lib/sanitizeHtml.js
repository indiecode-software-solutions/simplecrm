import DOMPurify from 'dompurify';

export function sanitizeHtml(dirtyHtml, extraConfig = {}) {
  if (!dirtyHtml) return '';
  return DOMPurify.sanitize(String(dirtyHtml), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: [
      'script',
      'style',
      'iframe',
      'object',
      'embed',
      'form',
      'input',
      'button',
      'textarea',
      'select'
    ],
    ADD_ATTR: ['target', 'rel', 'data-lead-name', 'class', 'style'],
    ...extraConfig
  });
}
