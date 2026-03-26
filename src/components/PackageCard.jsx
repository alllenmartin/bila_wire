export default function PackageCard({ title, price, hours, delay = 0 }) {
  return (
    <div
      className="package-card"
      style={{ animationDelay: `${delay}ms` }}
    >
      <span>{title}</span>
      <div className="package-right">
        <span>${price}</span>
        <button>Select</button>
      </div>
    </div>
  );
}
