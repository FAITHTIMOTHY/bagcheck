import { ShoppingBag } from "lucide-react";

export default function Brand() {
  return (
    <a className="brand" href="/" aria-label="BagCheck home">
      <span className="brand-mark"><ShoppingBag size={16} strokeWidth={2.6} /></span>
      <span>bagcheck</span>
    </a>
  );
}
