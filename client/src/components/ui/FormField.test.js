import { render, screen } from '@testing-library/react';
import FormField from './FormField';

describe('FormField', () => {
  it('labels the child input', () => {
    render(<FormField label="Nom"><input /></FormField>);

    expect(screen.getByLabelText('Nom')).toBeInTheDocument();
  });

  it('keeps the id of the child and points the label at it', () => {
    render(<FormField label="Nom"><input id="mon-id" /></FormField>);

    expect(screen.getByLabelText('Nom')).toHaveAttribute('id', 'mon-id');
  });

  it('flags a required field for assistive technologies, hiding the asterisk from them', () => {
    render(<FormField label="Nom" required><input /></FormField>);

    expect(screen.getByLabelText(/Nom/)).toHaveAttribute('aria-required', 'true');
    expect(screen.getByText('*')).toHaveAttribute('aria-hidden', 'true');
  });

  it('adds no required marker otherwise', () => {
    render(<FormField label="Nom"><input /></FormField>);

    expect(screen.getByLabelText('Nom')).not.toHaveAttribute('aria-required');
    expect(screen.queryByText('*')).not.toBeInTheDocument();
  });

  it('describes the field by its hint', () => {
    render(<FormField label="Nom" hint="Votre nom complet"><input /></FormField>);

    expect(screen.getByLabelText('Nom')).toHaveAccessibleDescription('Votre nom complet');
  });

  it('announces an error, marks the field invalid and replaces the hint', () => {
    render(<FormField label="Nom" hint="Votre nom complet" error="Requis"><input /></FormField>);
    const field = screen.getByLabelText('Nom');

    expect(screen.getByRole('alert')).toHaveTextContent('Requis');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAccessibleDescription('Requis');
    expect(screen.queryByText('Votre nom complet')).not.toBeInTheDocument();
  });

  it('adds no ARIA attributes when there is nothing to say', () => {
    render(<FormField label="Nom"><input /></FormField>);
    const field = screen.getByLabelText('Nom');

    expect(field).not.toHaveAttribute('aria-invalid');
    expect(field).not.toHaveAttribute('aria-describedby');
  });

  it('refuses more than one child', () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});

    expect(() => render(<FormField label="X"><input /><input /></FormField>)).toThrow();
  });
});
