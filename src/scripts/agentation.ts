import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { Agentation } from 'agentation';

const HOST_ID = 'agentation-root';

/**
 * Mounts the Agentation feedback toolbar.
 *
 * Imported dynamically behind an `import.meta.env.DEV` guard from the layout
 * so React and the toolbar are excluded from production builds.
 */
export function mountAgentation(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(HOST_ID)) return;

  const host = document.createElement('div');
  host.id = HOST_ID;
  document.body.appendChild(host);

  try {
    createRoot(host).render(
      createElement(Agentation, {
        appName: 'HateMyPDF',
        endpoint: import.meta.env.PUBLIC_AGENTATION_ENDPOINT,
      }),
    );
  } catch (error) {
    console.error('Failed to mount the Agentation toolbar:', error);
    host.remove();
  }
}
