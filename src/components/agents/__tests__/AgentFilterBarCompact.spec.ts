import { describe, expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import AgentFilterBar from '../AgentFilterBar.vue'
import type { AgentTabCounts } from '@/types/agents'

const agent = (id: number, count: number) => ({
  id,
  code: `AG-${id}`,
  name: `Agency ${id}`,
  rl_number: `RL-${5000 + id}`,
  is_active: true,
  count,
})

const COUNTS: AgentTabCounts = {
  none: 0,
  approved: 3,
  agents: [agent(1, 0), agent(2, 2), agent(3, 0), agent(4, 1)],
}

function mountBar(model: number | 'none' | null = null) {
  return mount(AgentFilterBar, {
    props: {
      counts: COUNTS,
      compact: true,
      modelValue: model,
      'onUpdate:modelValue': () => undefined,
    },
    attachTo: document.body,
  })
}

async function openList(wrapper: ReturnType<typeof mountBar>, text = '') {
  const input = wrapper.get('[data-agent-search] input')
  await input.trigger('focus')
  await input.trigger('click')
  if (text) await input.setValue(text)
  await flushPromises()
  return wrapper.findAll('[role="option"]')
}

describe('AgentFilterBar (compact)', () => {
  it('is one toolbar: a heading with what is shown, and one agent dropdown (no chips)', () => {
    const wrapper = mountBar()

    expect(wrapper.text()).toContain('Recruitment agent')
    expect(wrapper.get('[data-agent-showing]').text().replace(/\s+/g, ' ')).toBe(
      'All agents · 3 passports with 2 agents',
    )
    expect(wrapper.findAll('button[data-agent]')).toHaveLength(0)
    expect(wrapper.get('[data-agent-search] input').attributes('placeholder')).toBe(
      'All agents (3)',
    )
    wrapper.unmount()
  })

  it('lists agents with passports first, each with its RL number and count', async () => {
    const wrapper = mountBar()
    const options = await openList(wrapper)

    const names = options.map((o) => o.text())
    expect(names[0]).toContain('All agents (3)')
    expect(names[1]).toContain('Agency 2')
    expect(names[1]).toContain('RL-5002 · 2 passports')
    expect(names[2]).toContain('Agency 4')
    expect(names[names.length - 1]).toContain('no passports here')
    wrapper.unmount()
  })

  it('picks any agent by name, ID or RL number, and shows it', async () => {
    const wrapper = mountBar()
    const options = await openList(wrapper, 'RL-5003')

    const option = options.find((o) => o.text().includes('Agency 3'))!
    await option.trigger('mousedown')
    await option.trigger('click')
    const emitted = wrapper.emitted('update:modelValue')!
    expect(emitted[emitted.length - 1]).toEqual([3])
    wrapper.unmount()

    const chosen = mountBar(4)
    expect(chosen.get('[data-agent-showing]').text().replace(/\s+/g, ' ')).toBe(
      'Agency 4 · RL-5004 · 1 passport',
    )
    chosen.unmount()

    // An agent with no passports here: the count is highlighted in amber.
    const empty = mountBar(3)
    expect(empty.get('[data-agent-count]').text()).toBe('0 passports')
    expect(empty.get('[data-agent-count]').classes()).toContain('bg-amber-100')
    expect(empty.get('[data-agent-count]').classes()).toContain('text-amber-800')
    chosen.unmount()
  })
})
