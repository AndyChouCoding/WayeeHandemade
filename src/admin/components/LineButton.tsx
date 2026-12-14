import Button, { type ButtonProps } from '@mui/material/Button';

/** Outlined button that fills on hover — `.btn-line` in the 晴空 design. */
export default function LineButton({ sx, ...props }: ButtonProps) {
  return (
    <Button
      variant="outlined"
      {...props}
      sx={[
        {
          minHeight: 44,
          px: '26px',
          border: '1px solid',
          borderColor: 'sky.ink',
          color: 'sky.ink',
          fontSize: 14,
          letterSpacing: '.22em',
          transition: 'background .3s, color .3s',
          '&:hover': { bgcolor: 'sky.ink', color: 'sky.bg', borderColor: 'sky.ink' },
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    />
  );
}
