import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';

type Props<T extends { id: string }> = {
  items: T[];
  item: T;
  /** Accessible name of the item, e.g. its display name. */
  label: string;
  /** Receives every id in the new order. */
  onReorder: (ids: string[]) => void;
};

/** ↑ / ↓ buttons that move one item of an ordered list by one place. */
export default function OrderButtons<T extends { id: string }>({ items, item, label, onReorder }: Props<T>) {
  const index = items.indexOf(item);
  const move = (by: -1 | 1) => {
    const ids = items.map((i) => i.id);
    [ids[index], ids[index + by]] = [ids[index + by]!, ids[index]!];
    onReorder(ids);
  };
  return (
    <Box sx={{ display: 'flex', whiteSpace: 'nowrap' }}>
      <IconButton size="small" aria-label={`上移 ${label}`} disabled={index === 0} onClick={() => move(-1)}>
        ↑
      </IconButton>
      <IconButton size="small" aria-label={`下移 ${label}`} disabled={index === items.length - 1} onClick={() => move(1)}>
        ↓
      </IconButton>
    </Box>
  );
}
