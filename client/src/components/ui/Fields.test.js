import { createRef } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Input from './Input';
import Select from './Select';
import Textarea from './Textarea';
import Radio from './Radio';

describe('Input', () => {
  it('is a plain input forcing 16px so iOS does not zoom, keeping a caller style', () => {
    render(<Input aria-label="Nom" style={{ color: 'red' }} />);
    const el = screen.getByLabelText('Nom');

    expect(el.style.fontSize).toBe('16px');
    expect(el.style.color).toBe('red');
    expect(el.parentElement).toBe(document.body.firstChild);
  });

  it('lets a caller override the font size', () => {
    render(<Input aria-label="Nom" style={{ fontSize: '12px' }} />);

    expect(screen.getByLabelText('Nom').style.fontSize).toBe('12px');
  });

  it('passes props, forwards the ref and emits changes', async () => {
    const ref = createRef();
    const onChange = jest.fn();
    render(<Input ref={ref} aria-label="Nom" placeholder="Ici" onChange={onChange} />);

    await userEvent.type(screen.getByPlaceholderText('Ici'), 'ab');

    expect(ref.current).toBe(screen.getByLabelText('Nom'));
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('switches to the danger style on error', () => {
    const { rerender } = render(<Input aria-label="Nom" />);
    expect(screen.getByLabelText('Nom').className).toContain('border-border');

    rerender(<Input aria-label="Nom" error />);
    expect(screen.getByLabelText('Nom').className).toContain('border-danger');
  });

  it('adds room for the leading and trailing icons only when present', () => {
    const { rerender } = render(<Input aria-label="Nom" leadingIcon={<i>L</i>} />);
    expect(screen.getByText('L')).toBeInTheDocument();
    expect(screen.getByLabelText('Nom').className).toContain('pl-9');
    expect(screen.getByLabelText('Nom').className).not.toContain('pr-9');

    rerender(<Input aria-label="Nom" trailingIcon={<i>T</i>} />);
    expect(screen.getByText('T')).toBeInTheDocument();
    expect(screen.getByLabelText('Nom').className).toContain('pr-9');
    expect(screen.getByLabelText('Nom').className).not.toContain('pl-9');
  });
});

describe('Select', () => {
  it('renders its options and reports the choice', async () => {
    const onChange = jest.fn();
    render(
      <Select aria-label="Statut" onChange={onChange}>
        <option value="a">A</option>
        <option value="b">B</option>
      </Select>
    );

    await userEvent.selectOptions(screen.getByLabelText('Statut'), 'b');

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText('Statut')).toHaveValue('b');
  });

  it('forwards the ref, forces 16px and styles the error', () => {
    const ref = createRef();
    render(<Select ref={ref} aria-label="Statut" error><option>A</option></Select>);

    expect(ref.current).toBe(screen.getByLabelText('Statut'));
    expect(ref.current.style.fontSize).toBe('16px');
    expect(ref.current.className).toContain('border-danger');
  });
});

describe('Textarea', () => {
  it('defaults to 3 rows, accepts another count and forwards the ref', () => {
    const ref = createRef();
    const { rerender } = render(<Textarea ref={ref} aria-label="Texte" />);
    expect(ref.current).toHaveAttribute('rows', '3');
    expect(ref.current.className).toContain('resize-y');

    rerender(<Textarea ref={ref} aria-label="Texte" rows={6} />);
    expect(ref.current).toHaveAttribute('rows', '6');
  });

  it('calls the caller onInput', () => {
    const onInput = jest.fn();
    render(<Textarea aria-label="Texte" onInput={onInput} />);

    fireEvent.input(screen.getByLabelText('Texte'), { target: { value: 'x' } });

    expect(onInput).toHaveBeenCalledTimes(1);
  });

  it('grows to its content with autoGrow, and not otherwise', () => {
    const { rerender } = render(<Textarea aria-label="Texte" autoGrow />);
    const el = screen.getByLabelText('Texte');
    Object.defineProperty(el, 'scrollHeight', { value: 140, configurable: true });

    fireEvent.input(el, { target: { value: 'long' } });
    expect(el.style.height).toBe('140px');
    expect(el.className).toContain('resize-none');

    rerender(<Textarea aria-label="Texte" />);
    el.style.height = '';
    fireEvent.input(el, { target: { value: 'long2' } });
    expect(el.style.height).toBe('');
  });

  it('resets the height before measuring, so that it can also shrink', () => {
    render(<Textarea aria-label="Texte" autoGrow />);
    const el = screen.getByLabelText('Texte');
    let heightWhenMeasured;
    Object.defineProperty(el, 'scrollHeight', {
      configurable: true,
      get() {
        heightWhenMeasured = el.style.height;
        return 80;
      },
    });
    el.style.height = '300px';

    fireEvent.input(el, { target: { value: 'court' } });

    expect(heightWhenMeasured).toBe('auto');
    expect(el.style.height).toBe('80px');
  });

  it('styles the error', () => {
    render(<Textarea aria-label="Texte" error />);

    expect(screen.getByLabelText('Texte').className).toContain('border-danger');
  });
});

describe('Radio', () => {
  it('is named by its label, described, and reports a selection through its label', async () => {
    const onChange = jest.fn();
    render(<Radio label="Option A" description="Détail" name="g" checked={false} onChange={onChange} />);

    await userEvent.click(screen.getByText('Option A'));

    expect(screen.getByRole('radio', { name: /Option A/ })).toBeInTheDocument();
    expect(screen.getByText('Détail')).toBeInTheDocument();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('reflects checked, and does nothing when disabled', async () => {
    const onChange = jest.fn();
    render(<Radio label="A" checked disabled onChange={onChange} />);

    await userEvent.click(screen.getByText('A'));

    expect(screen.getByRole('radio')).toBeChecked();
    expect(screen.getByRole('radio')).toBeDisabled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('forwards extra props', () => {
    render(<Radio label="A" checked={false} onChange={() => {}} value="a" name="g" />);

    expect(screen.getByRole('radio')).toHaveAttribute('value', 'a');
    expect(screen.getByRole('radio')).toHaveAttribute('name', 'g');
  });
});
