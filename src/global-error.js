// Next's screen for a crash no error.js caught. Every page names it and almost
// none shows it, so the screen itself is fetched when it is needed.
import { jsx } from 'react/jsx-runtime';
import { useEffect, useState } from 'react';

const PLAIN = 'This page couldn’t load. Reload to try again.';

export default function GlobalError(props) {
  const [Screen, show] = useState(null);
  const [text, say] = useState('');
  useEffect(() => {
    import('./components/builtin/global-error.next.js').then(
      ({ default: screen }) => show(() => screen.default ?? screen),
      () => say(PLAIN),
    );
  }, []);
  return Screen
    ? jsx(Screen, props)
    : jsx('html', { id: '__next_error__', children: jsx('body', { children: text }) });
}
