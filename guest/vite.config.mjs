import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import hello, { target } from '../hello.config.mjs';

// npm run guest: بيبني صفحة الزبون في relay/site قبل نشر الوسيط
export default defineConfig({ root: import.meta.dirname, plugins: [react(), hello()], base: './', build: { ...target, outDir: '../relay/site', emptyOutDir: true } });
