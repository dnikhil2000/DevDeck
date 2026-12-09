type Position = { x: number; y: number }
type Particle = Position & { vx: number; vy: number }

export function startLoginNetwork(
  canvas: HTMLCanvasElement,
  pointer: Position,
  reducedMotion: boolean,
) {
  const drawingContext = canvas.getContext('2d')
  if (!drawingContext) return () => {}
  const context = drawingContext

  let width = 0
  let height = 0
  let particles: Particle[] = []
  let pulses: { from: Particle; to: Particle; progress: number }[] = []
  let frame = 0
  let frameCount = 0

  function line(from: Position, to: Position, color: string) {
    context.strokeStyle = color
    context.beginPath()
    context.moveTo(from.x, from.y)
    context.lineTo(to.x, to.y)
    context.stroke()
  }

  function dot({ x, y }: Position, radius: number, color: string) {
    context.fillStyle = color
    context.beginPath()
    context.arc(x, y, radius, 0, 2 * Math.PI)
    context.fill()
  }

  function draw() {
    context.clearRect(0, 0, width, height)
    frameCount++
    for (const particle of particles) {
      if (!reducedMotion) {
        particle.x += particle.vx
        particle.y += particle.vy
        if (particle.x < 0 || particle.x > width) particle.vx *= -1
        if (particle.y < 0 || particle.y > height) particle.vy *= -1
      }
      dot(particle, 1.4, 'rgba(170,180,255,.7)')
    }
    particles.forEach((from, index) => {
      for (let i = index + 1; i < particles.length; i++) {
        const to = particles[i]!
        const distance = Math.hypot(from.x - to.x, from.y - to.y)
        if (distance < 110)
          line(from, to, `rgba(140,150,255,${0.22 * (1 - distance / 110)})`)
      }
      const distance = Math.hypot(from.x - pointer.x, from.y - pointer.y)
      if (distance < 170)
        line(from, pointer, `rgba(94,234,212,${0.6 * (1 - distance / 170)})`)
    })
    if (reducedMotion) return

    if (frameCount % 30 === 0) {
      const from = particles[Math.floor(Math.random() * particles.length)]
      const to =
        from &&
        particles.find(
          (particle) =>
            particle !== from &&
            Math.hypot(from.x - particle.x, from.y - particle.y) < 110,
        )
      if (from && to) pulses.push({ from, to, progress: 0 })
    }
    pulses = pulses.filter((pulse) => pulse.progress < 1)
    context.shadowColor = '#5eead4'
    context.shadowBlur = 12
    for (const pulse of pulses) {
      pulse.progress += 0.03
      dot(
        {
          x: pulse.from.x + (pulse.to.x - pulse.from.x) * pulse.progress,
          y: pulse.from.y + (pulse.to.y - pulse.from.y) * pulse.progress,
        },
        2.6,
        'rgba(94,234,212,.95)',
      )
    }
    context.shadowBlur = 0
    frame = requestAnimationFrame(draw)
  }

  function resize() {
    width = canvas.clientWidth
    height = canvas.clientHeight
    const scale = window.devicePixelRatio || 1
    canvas.width = width * scale
    canvas.height = height * scale
    context.setTransform(scale, 0, 0, scale, 0, 0)
    particles = Array.from(
      { length: Math.round((width * height) / 16000) },
      () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.35,
        vy: (Math.random() - 0.5) * 0.35,
      }),
    )
    pulses = []
    if (reducedMotion) draw()
  }

  resize()
  if (!reducedMotion) draw()
  window.addEventListener('resize', resize)
  return () => {
    window.removeEventListener('resize', resize)
    cancelAnimationFrame(frame)
  }
}
