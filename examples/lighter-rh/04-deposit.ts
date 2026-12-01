import { ActionType, PerpsClient } from '@lifi/perps-sdk'
import { lighterRhProvider } from '@lifi/perps-sdk-provider-lighter'
import { createWalletClient, http, isHex, parseUnits } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { robinhood } from 'viem/chains'

const settings = { provider: 'lighter-rh', amount: '10' }

const privateKey = process.env.PRIVATE_KEY
if (!privateKey || !isHex(privateKey)) {
  throw new Error('Set PRIVATE_KEY in .env.')
}
const account = privateKeyToAccount(privateKey)
const perps = new PerpsClient({ providers: [lighterRhProvider()] })
perps.setUserWallet(
  createWalletClient({ account, chain: robinhood, transport: http() })
)

const request = { provider: settings.provider, address: account.address }
// Use the chain and token from the deposit flow.
// The wallet needs USDG for the deposit and ETH for the transaction fee.
const flow = await perps.getDepositFlow(request)
if (flow?.kind !== 'venueDepositPipeline') {
  throw new Error('Expected the Lighter RH venue deposit.')
}

console.log(
  await perps.execute({
    ...request,
    action: ActionType.DEPOSIT,
    params: {
      amount: parseUnits(settings.amount, flow.collateral.decimals).toString(),
      tokenAddress: flow.collateral.address,
      chainId: flow.chainId,
    },
  })
)
