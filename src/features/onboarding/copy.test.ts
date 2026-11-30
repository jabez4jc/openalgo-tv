import { COPY, deviceOffAdmin, deviceOffText, urlErrorText } from './copy'

describe('device-off copy', () => {
  test('web names Admin, Device sign-in and its page', () => {
    const t = deviceOffText({ kind: 'turned_off' }, 'web')
    expect(t.admin).toBe(true)
    expect(t.fix).toContain('Admin → Device sign-in')
    expect(t.fix).toContain('OpenAlgo TV')
    expect(deviceOffAdmin('web')).toEqual({
      label: 'Admin → Device sign-in',
      path: '/admin/device-sign-in',
    })
  })

  test('Desktop names its Admin page, /admin, and nothing of web', () => {
    const t = deviceOffText({ kind: 'turned_off' }, 'desktop')
    expect(t.fix).toContain('Admin page')
    expect(t.fix).not.toContain('Device sign-in')
    expect(deviceOffAdmin('desktop').path).toBe('/admin')
  })

  test('no copy says tap, phone or Mobile', () => {
    const all = [
      deviceOffText({ kind: 'turned_off' }, 'web').fix,
      deviceOffText({ kind: 'turned_off' }, 'desktop').fix,
      deviceOffText({ kind: 'off_other' }, 'web').fix,
      deviceOffText({ kind: 'version' }, 'web').fix,
      deviceOffText({ kind: 'scopes' }, 'web').fix,
      deviceOffText({ kind: 'not_ready' }, 'desktop').fix,
      ...Object.values(COPY),
      urlErrorText('dev_host_in_release'),
    ].join('\n')
    expect(all).not.toMatch(/\btap\b|phone|Mobile/i)
  })
})
