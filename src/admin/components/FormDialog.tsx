import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import { useState, type FormEvent, type ReactNode } from 'react';
import ErrorText from './ErrorText';
import LineButton from './LineButton';

type Props = {
  title: ReactNode;
  submitLabel?: string;
  onClose: () => void;
  /** Runs on submit; a rejection is shown in the dialog, which stays open. */
  onSubmit: () => Promise<void>;
  /** Disables the submit button, e.g. while the form is invalid or unchanged. */
  disabled?: boolean;
  maxWidth?: 'xs' | 'sm' | 'md';
  children: ReactNode;
};

/** A dialog wrapping a form: shows the request error, disables submit while it runs. */
export default function FormDialog({ title, submitLabel = '儲存', onClose, onSubmit, disabled, maxWidth = 'xs', children }: Props) {
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth={maxWidth} slotProps={{ paper: { component: 'form', onSubmit: submit } }}>
      <DialogTitle sx={{ letterSpacing: '.2em' }}>{title}</DialogTitle>
      <DialogContent>
        <ErrorText error={error} />
        <Stack sx={{ gap: 2, pt: 1 }}>{children}</Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 3 }}>
        <Button onClick={onClose}>取消</Button>
        <LineButton type="submit" disabled={busy || disabled}>
          {submitLabel}
        </LineButton>
      </DialogActions>
    </Dialog>
  );
}
