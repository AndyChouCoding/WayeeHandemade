import { site } from '@/data/site';
import LineButton from '../LineButton';

export default function AddToBag() {
  return <LineButton href={site.line}>透過 LINE 詢問這件作品</LineButton>;
}
