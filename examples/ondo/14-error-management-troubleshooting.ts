import { PerpsClient, PerpsError, PerpsErrorCode } from '@lifi/perps-sdk'
import { LocalJSONFileAdapter } from '@lifi/perps-sdk/node'
import { ondoProvider } from '@lifi/perps-sdk-provider-ondo'
import { isHex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'

const settings = { provider: 'ondo' }

const privateKey = process.env.PRIVATE_KEY
if (!privateKey || !isHex(privateKey)) {
  throw new Error('Set PRIVATE_KEY in .env.')
}
const { address } = privateKeyToAccount(privateKey)
const storage = new LocalJSONFileAdapter(
  new URL('.perps-storage.json', import.meta.url)
)
const perps = new PerpsClient({ providers: [ondoProvider({ storage })] })

// This example handles errors from a read.
// Check the returned results separately when you submit an action.
try {
  console.log(await perps.getOrders({ provider: settings.provider, address }))
} catch (error) {
  if (!(error instanceof PerpsError)) {
    throw error
  }

  switch (error.code) {
    case PerpsErrorCode.SetupRequired:
      console.error(
        'No Ondo session is stored. Complete the SIWE login in 03-onboarding.ts.'
      )
      break
    case PerpsErrorCode.Unauthorized:
      console.error(
        'Ondo rejected the session, and the SDK removed it. Sign in again.'
      )
      break
    case PerpsErrorCode.RateLimitExceeded:
      console.error(
        'Wait for the rate limit to reset before you repeat the read.'
      )
      break
    default:
      console.error(`Perps error ${error.code}: ${error.message}`)
  }
  process.exitCode = 1
}
