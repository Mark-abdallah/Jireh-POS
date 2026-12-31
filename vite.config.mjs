import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import hello, { target } from './hello.config.mjs';

export default defineConfig({ plugins: [react(), hello()], base: './', build: { ...target, chunkSizeWarningLimit: 900 } });
