import { describe, it, expect } from 'vitest'
import { smtpOptions } from './smtp'

const env = (vars: Record<string, string>) => (name: string) => vars[name]

describe('smtpOptions', () => {
  it('sends through Gmail as the shop account when SMTP_HOST is unset', () => {
    expect(smtpOptions(env({}), 'shop@gmail.com', 'app-pass')).toEqual({
      host: 'smtp.gmail.com', port: 465, secure: true,
      auth: { user: 'shop@gmail.com', pass: 'app-pass' },
    })
  })

  it('treats a blank SMTP_HOST as unset', () => {
    expect(smtpOptions(env({ SMTP_HOST: '  ' }), 'a@b.c', 'p').host).toBe('smtp.gmail.com')
  })

  it('sends to Mailpit with no login, as local development configures it', () => {
    // supabase/functions/.env.example: the Gmail values are still passed in,
    // but they are not Mailpit's login.
    expect(smtpOptions(env({ SMTP_HOST: 'inbucket', SMTP_PORT: '1025' }), 'shop@example.com', 'unused'))
      .toEqual({ host: 'inbucket', port: 1025, secure: false })
  })

  it('defaults the port by SMTP_SECURE', () => {
    expect(smtpOptions(env({ SMTP_HOST: 'mail.example' })).port).toBe(587)
    const tls = smtpOptions(env({ SMTP_HOST: 'mail.example', SMTP_SECURE: 'TRUE' }))
    expect(tls).toMatchObject({ port: 465, secure: true })
  })

  it('logs in with SMTP_USER and SMTP_PASS when both are given', () => {
    expect(smtpOptions(env({ SMTP_HOST: 'mail.example', SMTP_USER: 'u', SMTP_PASS: 'p' })).auth)
      .toEqual({ user: 'u', pass: 'p' })
    expect(smtpOptions(env({ SMTP_HOST: 'mail.example', SMTP_USER: 'u' })).auth).toBeUndefined()
  })

  it('refuses an SMTP_PORT that is not a port', () => {
    for (const bad of ['abc', '0', '70000', '25.5']) {
      expect(() => smtpOptions(env({ SMTP_HOST: 'mail.example', SMTP_PORT: bad }))).toThrow(/SMTP_PORT/)
    }
  })
})
