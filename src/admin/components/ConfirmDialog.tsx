import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Typography from '@mui/material/Typography';
import { useCallback, useState, type ReactNode } from 'react';

type Request = {
  title: ReactNode;
  message?: ReactNode;
  confirmLabel?: string;
  /** Red confirm button, for removals and cancellations. */
  danger?: boolean;
};

/**
 * Promise-based replacement for `window.confirm`:
 *   const [confirm, confirmDialog] = useConfirm();
 *   if (await confirm({ title: '確定要移除？', danger: true })) …
 * Render `confirmDialog` once in the component.
 */
export function useConfirm(): [(request: Request) => Promise<boolean>, ReactNode] {
  const [pending, setPending] = useState<(Request & { resolve: (ok: boolean) => void }) | null>(null);

  const confirm = useCallback((request: Request) => new Promise<boolean>((resolve) => setPending({ ...request, resolve })), []);

  const close = (ok: boolean) => {
    pending?.resolve(ok);
    setPending(null);
  };

  const dialog = pending && (
    <Dialog open onClose={() => close(false)} fullWidth maxWidth="xs">
      <DialogTitle sx={{ letterSpacing: '.2em' }}>{pending.title}</DialogTitle>
      {pending.message && (
        <DialogContent>
          <Typography sx={{ color: 'sky.body' }}>{pending.message}</Typography>
        </DialogContent>
      )}
      <DialogActions sx={{ px: 3, pb: 3 }}>
        <Button onClick={() => close(false)}>取消</Button>
        <Button variant="contained" color={pending.danger ? 'error' : 'primary'} onClick={() => close(true)} autoFocus>
          {pending.confirmLabel ?? '確定'}
        </Button>
      </DialogActions>
    </Dialog>
  );

  return [confirm, dialog];
}
