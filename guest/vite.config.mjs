import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import hello, { target } from '../hello.config.mjs';

// npm run guest: بيبني صفحة الزبون (index) وصفحة دخول الفريق (team) في relay/site قبل نشر الوسيط
export default defineConfig({ root: import.meta.dirname, plugins: [react(), hello()], base: './', build: { ...target, outDir: '../relay/site', emptyOutDir: true, rolldownOptions: { input: ['index.html', 'team.html'].map((f) => `${import.meta.dirname}/${f}`) } } });
