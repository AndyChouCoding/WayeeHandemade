import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const config = [
  ...nextVitals,
  ...nextTs,
  { ignores: ['.next/**', 'node_modules/**', 'docs/**', 'next-env.d.ts'] },
  {
    // The admin UI was ported as-is from the AndyStudio admin (Vite + React), which loads data in
    // effects. These React Compiler rules flag that pattern; refactoring it is a separate task.
    files: ['src/admin/**'],
    rules: {
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/refs': 'off',
      'react-hooks/preserve-manual-memoization': 'off',
    },
  },
];

export default config;
