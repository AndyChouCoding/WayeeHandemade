import Button, { type ButtonProps } from '@mui/material/Button';

type Props = ButtonProps & { solid?: boolean; external?: boolean };

/** Pill button: outlined, or filled (`solid`) for a page's main action. `external` opens another site in a new tab. */
export default function LineButton({ sx, solid, external, ...props }: Props) {
  return (
    <Button
      variant="outlined"
      {...props}
      {...(external && { component: 'a', target: '_blank', rel: 'noopener noreferrer' })}
      sx={[
        {
          gap: 2,
          minHeight: 48,
          px: '28px',
          borderRadius: '99px',
          border: '1px solid',
          borderColor: 'sky.accent',
          color: solid ? '#fff' : 'sky.accent',
          fontSize: 15,
          fontWeight: 500,
          letterSpacing: '.08em',
          bgcolor: solid ? 'sky.accent' : 'transparent',
          transition: 'background .2s, color .2s',
          '&:hover': { bgcolor: solid ? '#8E383E' : 'sky.accent', color: '#fff', borderColor: 'sky.accent' },
          '&.Mui-disabled': { bgcolor: 'transparent', color: 'sky.muted', borderColor: 'sky.line' },
        },
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    />
  );
}
