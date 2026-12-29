import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// npm run guest: بيبني صفحة الزبون في relay/site قبل نشر الوسيط
export default defineConfig({ root: import.meta.dirname, plugins: [react()], base: './', build: { outDir: '../relay/site', emptyOutDir: true } });
