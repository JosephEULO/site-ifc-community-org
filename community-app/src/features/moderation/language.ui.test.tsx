import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { chooseLanguageNow as showLanguage } from '@/core/languages';
import { ReportDialog } from './ReportDialog';

describe('the report dialog in another language', () => {
  it('shows its wording in Spanish, checks in Spanish, then goes back to English', async () => {
    const user = userEvent.setup();
    await act(() => showLanguage('es'));
    try {
      render(<ReportDialog postId="p5" authorName="Nia Brooks" onClose={() => {}} />);
      const dialog = await screen.findByRole('dialog', { name: 'Reportar esta publicación' });
      expect(within(dialog).getByRole('radio', { name: /Spam o estafa/ })).toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: 'Enviar reporte' }));
      expect(within(dialog).getByRole('alert')).toHaveTextContent('Elige un motivo.');
    } finally {
      await act(() => showLanguage('en'));
    }
    expect(await screen.findByRole('dialog', { name: 'Report this post' })).toBeInTheDocument();
  });
});
