import { expect } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { Editor } from '@tiptap/core';

/**
 * jsdom can't type into a contenteditable the way a browser does, so tests find the rich text
 * field by its accessible name and drive the real editor through its commands.
 */
export async function richEditor(name: string | RegExp, container: HTMLElement = document.body): Promise<{ el: HTMLElement; editor: Editor }> {
  const el = await within(container).findByRole('textbox', { name });
  await waitFor(() => expect((el as unknown as { editor?: Editor }).editor).toBeTruthy());
  return { el, editor: (el as unknown as { editor: Editor }).editor };
}

export async function fillRich(name: string | RegExp, text: string, container?: HTMLElement) {
  const { editor } = await richEditor(name, container);
  editor.commands.focus('end');
  editor.commands.insertContent(text);
}

export { screen };
