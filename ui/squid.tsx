export function Squid({ size = 32 }: { size?: number }) {
  return (
    <span aria-hidden="true" className="swimmer" style={{ fontSize: size }}>
      <span className="current">
        <img src="squid.png" alt="" draggable={false} />
      </span>
    </span>
  )
}
