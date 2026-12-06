import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import SearchFilterPanel from '../SearchFilterPanel.vue'

/** The search fields are shown (v-show sets display: none while hidden). */
const filtersShown = (w: ReturnType<typeof mountPanel>) =>
  (w.get('[data-filters]').element as HTMLElement).style.display !== 'none'

const mountPanel = (count: number) =>
  mount(SearchFilterPanel, {
    props: { count },
    slots: { default: '<input data-field />', actions: '<button data-extra>Print</button>' },
  })

describe('SearchFilterPanel', () => {
  it('keeps the search fields hidden until "Search filter" is clicked', async () => {
    const wrapper = mountPanel(0)

    expect(filtersShown(wrapper)).toBe(false)
    expect(wrapper.find('[data-filters-count]').exists()).toBe(false)
    expect(wrapper.find('[data-clear-filters]').exists()).toBe(false)
    // Other buttons stay beside it.
    expect(wrapper.find('[data-extra]').exists()).toBe(true)

    const toggle = wrapper.get('[data-filters-toggle]')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    await toggle.trigger('click')
    expect(filtersShown(wrapper)).toBe(true)
    expect(toggle.attributes('aria-expanded')).toBe('true')
    await toggle.trigger('click')
    expect(filtersShown(wrapper)).toBe(false)
  })

  it('starts open while filters are in use, with their count and Clear filters', async () => {
    const wrapper = mountPanel(2)

    expect(filtersShown(wrapper)).toBe(true)
    expect(wrapper.get('[data-filters-count]').text()).toBe('2')
    await wrapper.get('[data-clear-filters]').trigger('click')
    expect(wrapper.emitted('clear')).toHaveLength(1)
  })
})
