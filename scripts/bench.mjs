import { lint, summarize } from "../src/lint.mjs"
import { planBudget } from "../src/plan.mjs"
import { routeSkills } from "../src/route.mjs"

const counts = process.argv.slice(2).map(Number).filter((n) => Number.isFinite(n) && n > 0)
const sizes = counts.length ? counts : [100, 500, 1000]

function makeSkill(index) {
  const id = `skill-${index}`
  return {
    id,
    form: "dir",
    file: `/tmp/skills/${id}/SKILL.md`,
    source: { dir: "/tmp/skills", kind: "bench", scope: "project", order: 1 },
    order: 1,
    displayName: `Skill ${index}`,
    description: `Do task number ${index % 50} carefully and report the result with enough detail for a reviewer`,
    autoinvoke: undefined,
    disabled: undefined,
    hidden: false,
    advertised: true,
    body: "body ".repeat(20),
    bodyTokens: 25,
    bytes: 200,
    descriptionTokens: 20,
    hash: `hash-${index % 97}`,
    mtime: Date.now(),
  }
}

for (const size of sizes) {
  const skills = Array.from({ length: size }, (_, i) => makeSkill(i))
  const started = performance.now()
  const findings = lint(skills)
  const elapsed = performance.now() - started
  const summary = summarize(skills)
  const planStarted = performance.now()
  const plan = planBudget({ cwd: "/tmp", budget: 1200, skills }, { budget: 1200 })
  const planElapsed = performance.now() - planStarted

  const routeStarted = performance.now()
  let kept = 0
  for (let n = 0; n < 20; n++) {
    const task = n % 5 === 0 ? "ok" : `task number ${n % 50} carefully report the result`
    kept += routeSkills(skills, task).keep.length
  }
  const routeElapsed = performance.now() - routeStarted

  console.log(
    `n=${size}  lint=${elapsed.toFixed(1)}ms  plan=${planElapsed.toFixed(1)}ms  route20=${routeElapsed.toFixed(1)}ms  findings=${findings.length}  advertisedTokens=${summary.advertisedTokens}  hides=${plan.recommended.hides.length}  kept=${kept}`,
  )
}

if (!counts.length) {
  const words = Array.from({ length: 120 }, (_, i) => `token${String(i).padStart(3, "0")}`)
  const diverse = Array.from({ length: 1000 }, (_, i) => {
    const picked = []
    for (let k = 0; k < 14; k++) picked.push(words[(i * 5 + k * 11) % words.length])
    const skill = makeSkill(i)
    skill.description = picked.join(" ")
    skill.hash = `diverse-${i}`
    return skill
  })
  const planStarted = performance.now()
  const plan = planBudget({ cwd: "/tmp", budget: 1200, skills: diverse }, { budget: 1200 })
  const planElapsed = performance.now() - planStarted
  const routeStarted = performance.now()
  let kept = 0
  for (let n = 0; n < 30; n++) {
    const task = n % 5 === 0 ? "ok" : `please handle token${String(n).padStart(3, "0")} now`
    kept += routeSkills(diverse, task).keep.length
  }
  const routeElapsed = performance.now() - routeStarted
  console.log(
    `diverse n=1000  plan=${planElapsed.toFixed(1)}ms  route30=${routeElapsed.toFixed(1)}ms  hides=${plan.recommended.hides.length}  kept=${kept}`,
  )
}
