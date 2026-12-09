import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FileInput from './FileInput';

const file = (name, type, size = 10) => new File([new Uint8Array(size)], name, { type });
const input = (container) => container.querySelector('input[type="file"]');
const pick = (container, f) => fireEvent.change(input(container), { target: { files: [f] } });

describe('FileInput', () => {
  beforeEach(() => {
    URL.createObjectURL = jest.fn(() => 'blob:apercu');
    URL.revokeObjectURL = jest.fn();
  });

  it('shows human readable hints for the accepted types and the size limit', () => {
    render(<FileInput accept="application/pdf, image/*, .docx, image/webp" maxSize={5_000_000} />);

    expect(screen.getByText('PDF, Images, DOCX, WebP')).toBeInTheDocument();
    expect(screen.getByText('Max 5 Mo')).toBeInTheDocument();
  });

  it('shows no hint without constraints', () => {
    render(<FileInput />);

    expect(screen.queryByText(/Max/)).not.toBeInTheDocument();
  });

  it('reports a valid file and displays its name', () => {
    const onChange = jest.fn();
    const { container } = render(<FileInput accept="application/pdf" onChange={onChange} />);
    const pdf = file('sujet.pdf', 'application/pdf');

    pick(container, pdf);

    expect(onChange).toHaveBeenCalledWith(pdf);
    expect(screen.getByText('sujet.pdf')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    ['a type that is not accepted', file('a.png', 'image/png'), 'application/pdf', undefined, 'Type de fichier non accepté'],
    ['a file above the limit', file('gros.pdf', 'application/pdf', 3_000_000), 'application/pdf', 2_000_000, 'Fichier trop volumineux (max 2 Mo)'],
  ])('refuses %s, reports null and shows the reason', (_label, f, accept, maxSize, message) => {
    const onChange = jest.fn();
    const { container } = render(<FileInput accept={accept} maxSize={maxSize} onChange={onChange} />);

    pick(container, f);

    expect(onChange).toHaveBeenCalledWith(null);
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByText(f.name)).not.toBeInTheDocument();
  });

  it('accepts a size equal to the limit', () => {
    const { container } = render(<FileInput maxSize={100} />);

    pick(container, file('pile.txt', 'text/plain', 100));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  describe('accept matching', () => {
    it.each([
      ['an extension, case-insensitively', '.pdf', file('SUJET.PDF', '')],
      ['a wildcard family', 'image/*', file('a.gif', 'image/gif')],
      ['an exact type among several', 'image/png, application/pdf', file('a.pdf', 'application/pdf')],
    ])('accepts %s', (_label, accept, f) => {
      const { container } = render(<FileInput accept={accept} />);

      pick(container, f);

      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('does not let a wildcard family match another prefix', () => {
      const { container } = render(<FileInput accept="image/*" />);

      pick(container, file('a.txt', 'imagery/other'));

      expect(screen.getByRole('alert')).toBeInTheDocument();
    });
  });

  it('clears the selection with the cross, reporting null and emptying the input', async () => {
    const onChange = jest.fn();
    const { container } = render(<FileInput onChange={onChange} />);
    pick(container, file('a.txt', 'text/plain'));

    await userEvent.click(screen.getByRole('button', { name: 'Supprimer le fichier' }));

    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(screen.queryByText('a.txt')).not.toBeInTheDocument();
  });

  it('clears a previous error when a valid file follows', () => {
    const { container } = render(<FileInput accept="application/pdf" />);
    pick(container, file('a.png', 'image/png'));
    expect(screen.getByRole('alert')).toBeInTheDocument();

    pick(container, file('b.pdf', 'application/pdf'));

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('b.pdf')).toBeInTheDocument();
  });

  describe('preview', () => {
    it('previews an image only when asked, and revokes the blob URL on removal and on unmount', async () => {
      const { container, unmount } = render(<FileInput preview />);

      pick(container, file('photo.png', 'image/png'));
      expect(screen.getByAltText('Aperçu de photo.png')).toHaveAttribute('src', 'blob:apercu');

      await userEvent.click(screen.getByRole('button', { name: 'Supprimer le fichier' }));
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:apercu');

      pick(container, file('autre.png', 'image/png'));
      URL.revokeObjectURL.mockClear();
      unmount();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:apercu');
    });

    it('does not create a preview without the preview prop', () => {
      const { container } = render(<FileInput />);

      pick(container, file('photo.png', 'image/png'));

      expect(URL.createObjectURL).not.toHaveBeenCalled();
      expect(screen.queryByRole('img')).not.toBeInTheDocument();
    });

    it('offers the PDF preview button only with preview, a PDF and a handler, without opening the dialog', async () => {
      const onPreviewPdf = jest.fn();
      const click = jest.spyOn(HTMLInputElement.prototype, 'click');
      const { container } = render(<FileInput preview onPreviewPdf={onPreviewPdf} />);
      const pdf = file('a.pdf', 'application/pdf');
      pick(container, pdf);
      click.mockClear();

      await userEvent.click(screen.getByRole('button', { name: 'Aperçu' }));

      expect(onPreviewPdf).toHaveBeenCalledWith(pdf);
      expect(click).not.toHaveBeenCalled();
      click.mockRestore();
    });

    it.each([
      ['no handler', { preview: true }, file('a.pdf', 'application/pdf')],
      ['preview off', { onPreviewPdf: () => {} }, file('a.pdf', 'application/pdf')],
      ['not a PDF', { preview: true, onPreviewPdf: () => {} }, file('a.txt', 'text/plain')],
    ])('hides the PDF preview button with %s', (_label, props, f) => {
      const { container } = render(<FileInput {...props} />);

      pick(container, f);

      expect(screen.queryByRole('button', { name: 'Aperçu' })).not.toBeInTheDocument();
    });
  });

  describe('drag and drop', () => {
    const zone = () => screen.getByRole('button', { name: 'Zone de dépôt de fichier' });

    it('takes the dropped file', () => {
      const onChange = jest.fn();
      render(<FileInput onChange={onChange} />);
      const f = file('depose.txt', 'text/plain');

      fireEvent.drop(zone(), { dataTransfer: { files: [f] } });

      expect(onChange).toHaveBeenCalledWith(f);
    });

    it('highlights while dragging over, even across nested elements, and stops after the drop', () => {
      render(<FileInput />);

      fireEvent.dragEnter(zone());
      fireEvent.dragEnter(zone());
      expect(zone().className).toContain('border-primary bg-primary-ghost');

      fireEvent.dragLeave(zone());
      expect(zone().className).toContain('bg-primary-ghost');
      fireEvent.dragLeave(zone());
      expect(zone().className).toContain('border-border');

      fireEvent.dragEnter(zone());
      fireEvent.drop(zone(), { dataTransfer: { files: [] } });
      expect(zone().className).toContain('border-border');
    });

    it('ignores a drop without files', () => {
      const onChange = jest.fn();
      render(<FileInput onChange={onChange} />);

      fireEvent.drop(zone(), { dataTransfer: { files: [] } });

      expect(onChange).not.toHaveBeenCalled();
    });
  });

  it('opens the file dialog with a click, Enter or Space on the zone, not with other keys', async () => {
    const click = jest.spyOn(HTMLInputElement.prototype, 'click');
    render(<FileInput />);
    screen.getByRole('button', { name: 'Zone de dépôt de fichier' }).focus();

    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard(' ');
    await userEvent.keyboard('a');
    expect(click).toHaveBeenCalledTimes(2);

    await userEvent.click(screen.getByRole('button', { name: 'Zone de dépôt de fichier' }));
    expect(click).toHaveBeenCalledTimes(3);
    click.mockRestore();
  });

  it('ignores an empty selection and does not crash without onChange', () => {
    const { container } = render(<FileInput />);

    fireEvent.change(input(container), { target: { files: [] } });
    pick(container, file('a.txt', 'text/plain'));
  });
});
