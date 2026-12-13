import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { LazyMotion, MotionConfig } from 'motion/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router';
import { router } from './app/router';
import './styles.css';
import { installErrorReporter } from '@/core/operations/errorReporter';
import { installStaleChunkReload } from '@/core/operations/staleChunkReload';
import { createAppQueryClient } from '@/core/queryClient';
import '@/core/i18n';

// The preview frame can drop the page's <html lang>; screen readers need it to pick a voice.
if (!document.documentElement.lang) document.documentElement.lang = 'en';

const loadMotionFeatures = () => import('./app/motionFeatures').then((mod) => mod.default);
const queryClient = createAppQueryClient();

installErrorReporter();
installStaleChunkReload();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* reducedMotion="user" turns movement off for people who ask their OS for less motion. */}
    {/* The animation engine loads after the first paint, so pages show sooner. */}
    <LazyMotion features={loadMotionFeatures} strict>
      <MotionConfig reducedMotion="user">
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </MotionConfig>
    </LazyMotion>
  </StrictMode>,
);
