import Paper from '@mui/material/Paper';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import type { SxProps, Theme } from '@mui/material/styles';
import type { ReactNode } from 'react';

export type Column<T> = {
  label: ReactNode;
  render: (row: T) => ReactNode;
  align?: 'left' | 'right' | 'center';
  /** Hidden below the `sm` breakpoint. */
  hideOnMobile?: boolean;
  sx?: SxProps<Theme>;
};

type Props<T> = {
  columns: (Column<T> | false | null | undefined)[];
  rows: T[];
  rowKey: (row: T) => string;
  emptyText?: string;
  size?: 'small' | 'medium';
};

const mobileHidden = { display: { xs: 'none', sm: 'table-cell' } } as const;

/** Paper table with a header row and an empty-state row. Falsy columns are skipped, for conditional actions. */
export default function DataTable<T>({ columns, rows, rowKey, emptyText = '尚無資料', size }: Props<T>) {
  const visible = columns.filter((c): c is Column<T> => !!c);
  const cellSx = (c: Column<T>) => [c.hideOnMobile ? mobileHidden : {}, ...(Array.isArray(c.sx) ? c.sx : [c.sx])];

  return (
    <TableContainer component={Paper} sx={{ bgcolor: 'sky.paper' }}>
      <Table size={size}>
        <TableHead>
          <TableRow>
            {visible.map((c, i) => (
              <TableCell key={i} align={c.align} sx={c.hideOnMobile ? mobileHidden : undefined}>
                {c.label}
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={rowKey(row)}>
              {visible.map((c, i) => (
                <TableCell key={i} align={c.align} sx={cellSx(c)}>
                  {c.render(row)}
                </TableCell>
              ))}
            </TableRow>
          ))}
          {rows.length === 0 && (
            <TableRow>
              <TableCell colSpan={visible.length} sx={{ color: 'sky.muted' }}>
                {emptyText}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
