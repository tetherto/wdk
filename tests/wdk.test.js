'use strict'

import { beforeEach, describe, expect, jest, test } from '@jest/globals'

import WalletManager from '@tetherto/wdk-wallet'

import { BridgeProtocol, LendingProtocol, SdaProtocol, SwapProtocol, SwidgeProtocol, X402Protocol } from '@tetherto/wdk-wallet/protocols'

import WDK from '../index.js'

const SEED_PHRASE = 'cook voyage document eight skate token alien guide drink uncle term abuse'

const getAccountMock = jest.fn(),
      getAccountByPathMock = jest.fn(),
      getFeeRatesMock = jest.fn(),
      disposeMock = jest.fn()

const WalletManagerMock = jest.fn().mockImplementation((seed, config) => {
  return Object.create(WalletManager.prototype, {
    getAccount: {
      value: getAccountMock
    },
    getAccountByPath: {
      value: getAccountByPathMock
    },
    getFeeRates: {
      value: getFeeRatesMock
    },
    dispose: {
      value: disposeMock
    }
  })
})

describe('WDK', () => {
  const DUMMY_ACCOUNT = {
    getAddress: async () => {
      return '0xa460AEbce0d3A4BecAd8ccf9D6D4861296c503Bd'
    }
  }

  const CONFIG = { transferMaxFee: 100, transactionMaxFee: 500 }

  let wdk

  beforeEach(() => {
    wdk = new WDK(SEED_PHRASE)
  })

  describe('getAccount', () => {
    beforeEach(() => {
      getAccountMock.mockResolvedValue(DUMMY_ACCOUNT)
    })

    test('should return the account at the given index', async () => {
      wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

      const account = await wdk.getAccount('ethereum', 0)

      expect(WalletManagerMock).toHaveBeenCalledWith(SEED_PHRASE, CONFIG)

      expect(getAccountMock).toHaveBeenCalledWith(0)

      expect(account).toEqual(DUMMY_ACCOUNT)
    })

    test('should trigger middlewares', async () => {
      const middleware = jest.fn()

      wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
                .registerMiddleware('ethereum', middleware)

      const account = await wdk.getAccount('ethereum', 0)

      expect(middleware).toHaveBeenCalledWith(DUMMY_ACCOUNT, { blockchain: 'ethereum', index: 0, path: undefined })

      expect(account).toEqual(DUMMY_ACCOUNT)
    })

    test('should return the account a middleware replaces it with, to later middlewares and to the caller', async () => {
      const DUMMY_REPLACEMENT = { getAddress: async () => '0xdummy-replacement' }

      const replacingMiddleware = jest.fn().mockResolvedValue(DUMMY_REPLACEMENT)

      const laterMiddleware = jest.fn()

      wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
                .registerMiddleware('ethereum', replacingMiddleware)
                .registerMiddleware('ethereum', laterMiddleware)

      const account = await wdk.getAccount('ethereum', 0)

      expect(replacingMiddleware).toHaveBeenCalledWith(DUMMY_ACCOUNT, { blockchain: 'ethereum', index: 0, path: undefined })

      expect(laterMiddleware).toHaveBeenCalledWith(DUMMY_REPLACEMENT, { blockchain: 'ethereum', index: 0, path: undefined })

      expect(account).toBe(DUMMY_REPLACEMENT)
    })

    test('should pass middlewares the path the account had when it was first retrieved', async () => {
      const DUMMY_ACCOUNT_WITH_PATH = { path: "m/44'/60'/0'/0/0" }

      getAccountMock.mockResolvedValue(DUMMY_ACCOUNT_WITH_PATH)

      const middleware = jest.fn()

      wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
                .registerMiddleware('ethereum', middleware)

      await wdk.getAccount('ethereum', 0)

      DUMMY_ACCOUNT_WITH_PATH.path = "m/44'/60'/0'/0/1"

      await wdk.getAccount('ethereum', 0)

      expect(middleware).toHaveBeenNthCalledWith(2, DUMMY_ACCOUNT_WITH_PATH, { blockchain: 'ethereum', index: 0, path: "m/44'/60'/0'/0/0" })
    })

    test('should pass middlewares a null path for an account not bound to a BIP-44 position', async () => {
      const DUMMY_ACCOUNT_WITHOUT_PATH = { path: null }

      getAccountMock.mockResolvedValue(DUMMY_ACCOUNT_WITHOUT_PATH)

      const middleware = jest.fn()

      wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
                .registerMiddleware('ethereum', middleware)

      await wdk.getAccount('ethereum', 0)

      expect(middleware).toHaveBeenCalledWith(DUMMY_ACCOUNT_WITHOUT_PATH, { blockchain: 'ethereum', index: 0, path: null })
    })

    test('should throw if no wallet has been registered for the given blockchain', async () => {
      await expect(wdk.getAccount('ethereum', 0))
        .rejects.toThrow('No wallet registered for blockchain: ethereum.')
    })

    describe('should decorate the account instance with', () => {
      describe('getSwapProtocol', () => {
        const SWAP_CONFIG = { swapMaxFee: 100 }

        let SwapProtocolMock

        beforeEach(() => {
          SwapProtocolMock = jest.fn()

          Object.setPrototypeOf(SwapProtocolMock.prototype, SwapProtocol.prototype)
        })

        test("should build the account's swap protocol with the wrapper that requests it", async () => {
          let wrapper

          const middleware = async (account) => {
            wrapper = {
              registerProtocol: account.registerProtocol,
              getSwapProtocol: (label) => account._buildProtocol('swap', label, wrapper)
            }

            return wrapper
          }

          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
                    .registerMiddleware('ethereum', middleware)

          const account = await wdk.getAccount('ethereum', 0)

          account.registerProtocol('test', SwapProtocolMock, SWAP_CONFIG)

          const protocol = account.getSwapProtocol('test')

          expect(SwapProtocolMock).toHaveBeenCalledWith(wrapper, SWAP_CONFIG)

          expect(protocol).toBe(SwapProtocolMock.mock.instances[0])
        })

        test("should build the blockchain's swap protocol with the original account, even for a wrapper", async () => {
          let wrapper

          const middleware = async (account) => {
            wrapper = {
              getSwapProtocol: (label) => account._buildProtocol('swap', label, wrapper)
            }

            return wrapper
          }

          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
                    .registerProtocol('ethereum', 'test', SwapProtocolMock, SWAP_CONFIG)
                    .registerMiddleware('ethereum', middleware)

          const account = await wdk.getAccount('ethereum', 0)

          account.getSwapProtocol('test')

          expect(SwapProtocolMock).toHaveBeenCalledWith(DUMMY_ACCOUNT, SWAP_CONFIG)
        })

        test("should return the swap protocol registered for the account's blockchain and the given label", async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
                    .registerProtocol('ethereum', 'test', SwapProtocolMock, SWAP_CONFIG)

          const account = await wdk.getAccount('ethereum', 0)

          const protocol = account.getSwapProtocol('test')

          expect(SwapProtocolMock).toHaveBeenCalledWith(account, SWAP_CONFIG)

          expect(protocol).toBeInstanceOf(SwapProtocolMock)
        })

        test('should return the swap protocol registered for the account and the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccount('ethereum', 0)

          account.registerProtocol('test', SwapProtocolMock, SWAP_CONFIG)

          const protocol = account.getSwapProtocol('test')

          expect(SwapProtocolMock).toHaveBeenCalledWith(account, SWAP_CONFIG)

          expect(protocol).toBeInstanceOf(SwapProtocolMock)
        })

        test('should throw if no swap protocol has been registered for the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccount('ethereum', 0)

          expect(() => account.getSwapProtocol('test'))
            .toThrow('No swap protocol registered for label: test.')
        })

        test('should preserve account-scoped protocols across repeated getAccount calls', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccount('ethereum', 0)
          account.registerProtocol('test', SwapProtocolMock, SWAP_CONFIG)

          const sameAccount = await wdk.getAccount('ethereum', 0)

          expect(sameAccount.getSwapProtocol('test')).toBeInstanceOf(SwapProtocolMock)
        })
      })

      describe('getBridgeProtocol', () => {
        const BRIDGE_CONFIG = { bridgeMaxFee: 100 }

        let BridgeProtocolMock

        beforeEach(() => {
          BridgeProtocolMock = jest.fn()

          Object.setPrototypeOf(BridgeProtocolMock.prototype, BridgeProtocol.prototype)
        })

        test("should return the bridge protocol registered for the account's blockchain and the given label", async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
                    .registerProtocol('ethereum', 'test', BridgeProtocolMock, BRIDGE_CONFIG)

          const account = await wdk.getAccount('ethereum', 0)

          const protocol = account.getBridgeProtocol('test')

          expect(BridgeProtocolMock).toHaveBeenCalledWith(account, BRIDGE_CONFIG)

          expect(protocol).toBeInstanceOf(BridgeProtocolMock)
        })

        test('should return the bridge protocol registered for the account and the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccount('ethereum', 0)

          account.registerProtocol('test', BridgeProtocolMock, BRIDGE_CONFIG)

          const protocol = account.getBridgeProtocol('test')

          expect(BridgeProtocolMock).toHaveBeenCalledWith(account, BRIDGE_CONFIG)

          expect(protocol).toBeInstanceOf(BridgeProtocolMock)
        })

        test('should throw if no bridge protocol has been registered for the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccount('ethereum', 0)

          expect(() => account.getBridgeProtocol('test'))
            .toThrow('No bridge protocol registered for label: test.')
        })

        test('should preserve account-scoped protocols across repeated getAccount calls', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccount('ethereum', 0)
          account.registerProtocol('test', BridgeProtocolMock, BRIDGE_CONFIG)

          const sameAccount = await wdk.getAccount('ethereum', 0)

          expect(sameAccount.getBridgeProtocol('test')).toBeInstanceOf(BridgeProtocolMock)
        })
      })

      describe('getLendingProtocol', () => {
        let LendingProtocolMock

        beforeEach(() => {
          LendingProtocolMock = jest.fn()

          Object.setPrototypeOf(LendingProtocolMock.prototype, LendingProtocol.prototype)
        })

        test("should return the lending protocol registered for the account's blockchain and the given label", async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
                    .registerProtocol('ethereum', 'test', LendingProtocolMock, undefined)

          const account = await wdk.getAccount('ethereum', 0)

          const protocol = account.getLendingProtocol('test')

          expect(LendingProtocolMock).toHaveBeenCalledWith(account, undefined)

          expect(protocol).toBeInstanceOf(LendingProtocolMock)
        })

        test('should return the lending protocol registered for the account and the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccount('ethereum', 0)

          account.registerProtocol('test', LendingProtocolMock, undefined)

          const protocol = account.getLendingProtocol('test')

          expect(LendingProtocolMock).toHaveBeenCalledWith(account, undefined)

          expect(protocol).toBeInstanceOf(LendingProtocolMock)
        })

        test('should throw if no lending protocol has been registered for the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccount('ethereum', 0)

          expect(() => account.getLendingProtocol('test'))
            .toThrow('No lending protocol registered for label: test.')
        })

        test('should preserve account-scoped protocols across repeated getAccount calls', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccount('ethereum', 0)
          account.registerProtocol('test', LendingProtocolMock, undefined)

          const sameAccount = await wdk.getAccount('ethereum', 0)

          expect(sameAccount.getLendingProtocol('test')).toBeInstanceOf(LendingProtocolMock)
        })
      })

      describe('getSwidgeProtocol', () => {
        const SWIDGE_CONFIG = { maxNetworkFeeBps: 100 }

        let SwidgeProtocolMock

        beforeEach(() => {
          SwidgeProtocolMock = jest.fn()

          Object.setPrototypeOf(SwidgeProtocolMock.prototype, SwidgeProtocol.prototype)
        })

        test("should return the swidge protocol registered for the account's blockchain and the given label", async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
                    .registerProtocol('ethereum', 'test', SwidgeProtocolMock, SWIDGE_CONFIG)

          const account = await wdk.getAccount('ethereum', 0)

          const protocol = account.getSwidgeProtocol('test')

          expect(SwidgeProtocolMock).toHaveBeenCalledWith(account, SWIDGE_CONFIG)

          expect(protocol).toBeInstanceOf(SwidgeProtocolMock)
        })

        test('should return the swidge protocol registered for the account and the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccount('ethereum', 0)

          account.registerProtocol('test', SwidgeProtocolMock, SWIDGE_CONFIG)

          const protocol = account.getSwidgeProtocol('test')

          expect(SwidgeProtocolMock).toHaveBeenCalledWith(account, SWIDGE_CONFIG)

          expect(protocol).toBeInstanceOf(SwidgeProtocolMock)
        })

        test('should throw if no swidge protocol has been registered for the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccount('ethereum', 0)

          expect(() => account.getSwidgeProtocol('test'))
            .toThrow('No swidge protocol registered for label: test.')
        })

        test('should preserve account-scoped protocols across repeated getAccount calls', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccount('ethereum', 0)
          account.registerProtocol('test', SwidgeProtocolMock, SWIDGE_CONFIG)

          const sameAccount = await wdk.getAccount('ethereum', 0)

          expect(sameAccount.getSwidgeProtocol('test')).toBeInstanceOf(SwidgeProtocolMock)
        })
      })

      describe('getSdaProtocol', () => {
        const SDA_CONFIG = { apiKey: 'dummy-key' }

        let SdaProtocolMock

        beforeEach(() => {
          SdaProtocolMock = jest.fn()

          Object.setPrototypeOf(SdaProtocolMock.prototype, SdaProtocol.prototype)
        })

        test("should return the sda protocol registered for the account's blockchain and the given label", async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
                    .registerProtocol('ethereum', 'test', SdaProtocolMock, SDA_CONFIG)

          const account = await wdk.getAccount('ethereum', 0)

          const protocol = account.getSdaProtocol('test')

          expect(SdaProtocolMock).toHaveBeenCalledWith(account, SDA_CONFIG)

          expect(protocol).toBeInstanceOf(SdaProtocolMock)
        })

        test('should return the sda protocol registered for the account and the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccount('ethereum', 0)

          account.registerProtocol('test', SdaProtocolMock, SDA_CONFIG)

          const protocol = account.getSdaProtocol('test')

          expect(SdaProtocolMock).toHaveBeenCalledWith(account, SDA_CONFIG)

          expect(protocol).toBeInstanceOf(SdaProtocolMock)
        })

        test('should throw if no sda protocol has been registered for the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccount('ethereum', 0)

          expect(() => account.getSdaProtocol('test'))
            .toThrow('No sda protocol registered for label: test.')
        })

        test('should preserve account-scoped protocols across repeated getAccount calls', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccount('ethereum', 0)
          account.registerProtocol('test', SdaProtocolMock, SDA_CONFIG)

          const sameAccount = await wdk.getAccount('ethereum', 0)

          expect(sameAccount.getSdaProtocol('test')).toBeInstanceOf(SdaProtocolMock)
        })
      })

      describe('getX402Protocol', () => {
        const X402_CONFIG = { network: 'eip155:84532' }

        let X402ProtocolMock

        beforeEach(() => {
          X402ProtocolMock = jest.fn()

          Object.setPrototypeOf(X402ProtocolMock.prototype, X402Protocol.prototype)
        })

        test("should return the x402 protocol registered for the account's blockchain and the given label", async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
                    .registerProtocol('ethereum', 'test', X402ProtocolMock, X402_CONFIG)

          const account = await wdk.getAccount('ethereum', 0)

          const protocol = account.getX402Protocol('test')

          expect(X402ProtocolMock).toHaveBeenCalledWith(account, X402_CONFIG)

          expect(protocol).toBeInstanceOf(X402ProtocolMock)
        })

        test('should return the x402 protocol registered for the account and the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccount('ethereum', 0)

          account.registerProtocol('test', X402ProtocolMock, X402_CONFIG)

          const protocol = account.getX402Protocol('test')

          expect(X402ProtocolMock).toHaveBeenCalledWith(account, X402_CONFIG)

          expect(protocol).toBeInstanceOf(X402ProtocolMock)
        })

        test("should build the blockchain's x402 protocol with the wrapper that requests it, not the original account", async () => {
          let wrapper

          const middleware = async (account) => {
            wrapper = {
              getX402Protocol: (label) => account._buildProtocol('x402', label, wrapper)
            }

            return wrapper
          }

          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
                    .registerProtocol('ethereum', 'test', X402ProtocolMock, X402_CONFIG)
                    .registerMiddleware('ethereum', middleware)

          const account = await wdk.getAccount('ethereum', 0)

          const protocol = account.getX402Protocol('test')

          expect(X402ProtocolMock).toHaveBeenCalledWith(wrapper, X402_CONFIG)

          expect(X402ProtocolMock).not.toHaveBeenCalledWith(DUMMY_ACCOUNT, expect.anything())

          expect(protocol).toBe(X402ProtocolMock.mock.instances[0])
        })

        test('should throw if no x402 protocol has been registered for the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccount('ethereum', 0)

          expect(() => account.getX402Protocol('test'))
            .toThrow('No x402 protocol registered for label: test.')
        })

        test('should preserve account-scoped protocols across repeated getAccount calls', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccount('ethereum', 0)
          account.registerProtocol('test', X402ProtocolMock, X402_CONFIG)

          const sameAccount = await wdk.getAccount('ethereum', 0)

          expect(sameAccount.getX402Protocol('test')).toBeInstanceOf(X402ProtocolMock)
        })
      })
    })
  })

  describe('getAccountByPath', () => {
    beforeEach(() => {
      getAccountByPathMock.mockResolvedValue(DUMMY_ACCOUNT)
    })

    test('should return the account at the given path', async () => {
      wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

      const account = await wdk.getAccountByPath('ethereum', "0'/0/0")

      expect(WalletManagerMock).toHaveBeenCalledWith(SEED_PHRASE, CONFIG)

      expect(getAccountByPathMock).toHaveBeenCalledWith("0'/0/0")

      expect(account).toEqual(DUMMY_ACCOUNT)
    })

    test('should trigger middlewares', async () => {
      const middleware = jest.fn()

      wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
                .registerMiddleware('ethereum', middleware)

      const account = await wdk.getAccountByPath('ethereum', "0'/0/0")

      expect(middleware).toHaveBeenCalledWith(DUMMY_ACCOUNT, { blockchain: 'ethereum', path: undefined })

      expect(account).toEqual(DUMMY_ACCOUNT)
    })

    test('should return the account a middleware replaces it with', async () => {
      const DUMMY_REPLACEMENT = { getAddress: async () => '0xdummy-replacement' }

      const middleware = jest.fn().mockResolvedValue(DUMMY_REPLACEMENT)

      wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
                .registerMiddleware('ethereum', middleware)

      const account = await wdk.getAccountByPath('ethereum', "0'/0/0")

      expect(middleware).toHaveBeenCalledWith(DUMMY_ACCOUNT, { blockchain: 'ethereum', path: undefined })

      expect(account).toBe(DUMMY_REPLACEMENT)
    })

    test('should throw if no wallet has been registered for the given blockchain', async () => {
      await expect(wdk.getAccountByPath('ethereum', "0'/0/0"))
        .rejects.toThrow('No wallet registered for blockchain: ethereum.')
    })

    describe('should decorate the account instance with', () => {
      describe('getSwapProtocol', () => {
        const SWAP_CONFIG = { swapMaxFee: 100 }

        let SwapProtocolMock

        beforeEach(() => {
          SwapProtocolMock = jest.fn()

          Object.setPrototypeOf(SwapProtocolMock.prototype, SwapProtocol.prototype)
        })

        test("should return the swap protocol registered for the account's blockchain and the given label", async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
                    .registerProtocol('ethereum', 'test', SwapProtocolMock, SWAP_CONFIG)

          const account = await wdk.getAccountByPath('ethereum', "0'/0/0")

          const protocol = account.getSwapProtocol('test')

          expect(SwapProtocolMock).toHaveBeenCalledWith(account, SWAP_CONFIG)

          expect(protocol).toBeInstanceOf(SwapProtocolMock)
        })

        test('should return the swap protocol registered for the account and the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccountByPath('ethereum', "0'/0/0")

          account.registerProtocol('test', SwapProtocolMock, SWAP_CONFIG)

          const protocol = account.getSwapProtocol('test')

          expect(SwapProtocolMock).toHaveBeenCalledWith(account, SWAP_CONFIG)

          expect(protocol).toBeInstanceOf(SwapProtocolMock)
        })

        test('should throw if no swap protocol has been registered for the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccountByPath('ethereum', "0'/0/0")

          expect(() => account.getSwapProtocol('test'))
            .toThrow('No swap protocol registered for label: test.')
        })
      })

      describe('getBridgeProtocol', () => {
        const BRIDGE_CONFIG = { bridgeMaxFee: 100 }

        let BridgeProtocolMock

        beforeEach(() => {
          BridgeProtocolMock = jest.fn()

          Object.setPrototypeOf(BridgeProtocolMock.prototype, BridgeProtocol.prototype)
        })

        test("should return the bridge protocol registered for the account's blockchain and the given label", async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
                    .registerProtocol('ethereum', 'test', BridgeProtocolMock, BRIDGE_CONFIG)

          const account = await wdk.getAccountByPath('ethereum', "0'/0/0")

          const protocol = account.getBridgeProtocol('test')

          expect(BridgeProtocolMock).toHaveBeenCalledWith(account, BRIDGE_CONFIG)

          expect(protocol).toBeInstanceOf(BridgeProtocolMock)
        })

        test('should return the bridge protocol registered for the account and the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccountByPath('ethereum', "0'/0/0")

          account.registerProtocol('test', BridgeProtocolMock, BRIDGE_CONFIG)

          const protocol = account.getBridgeProtocol('test')

          expect(BridgeProtocolMock).toHaveBeenCalledWith(account, BRIDGE_CONFIG)

          expect(protocol).toBeInstanceOf(BridgeProtocolMock)
        })

        test('should throw if no bridge protocol has been registered for the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccountByPath('ethereum', "0'/0/0")

          expect(() => account.getBridgeProtocol('test'))
            .toThrow('No bridge protocol registered for label: test.')
        })
      })

      describe('getLendingProtocol', () => {
        let LendingProtocolMock

        beforeEach(() => {
          LendingProtocolMock = jest.fn()

          Object.setPrototypeOf(LendingProtocolMock.prototype, LendingProtocol.prototype)
        })

        test("should return the lending protocol registered for the account's blockchain and the given label", async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
                    .registerProtocol('ethereum', 'test', LendingProtocolMock, undefined)

          const account = await wdk.getAccountByPath('ethereum', "0'/0/0")

          const protocol = account.getLendingProtocol('test')

          expect(LendingProtocolMock).toHaveBeenCalledWith(account, undefined)

          expect(protocol).toBeInstanceOf(LendingProtocolMock)
        })

        test('should return the lending protocol registered for the account and the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccountByPath('ethereum', "0'/0/0")

          account.registerProtocol('test', LendingProtocolMock, undefined)

          const protocol = account.getLendingProtocol('test')

          expect(LendingProtocolMock).toHaveBeenCalledWith(account, undefined)

          expect(protocol).toBeInstanceOf(LendingProtocolMock)
        })

        test('should throw if no lending protocol has been registered for the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccountByPath('ethereum', "0'/0/0")

          expect(() => account.getLendingProtocol('test'))
            .toThrow('No lending protocol registered for label: test.')
        })
      })

      describe('getSwidgeProtocol', () => {
        const SWIDGE_CONFIG = { maxNetworkFeeBps: 100 }

        let SwidgeProtocolMock

        beforeEach(() => {
          SwidgeProtocolMock = jest.fn()

          Object.setPrototypeOf(SwidgeProtocolMock.prototype, SwidgeProtocol.prototype)
        })

        test("should return the swidge protocol registered for the account's blockchain and the given label", async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
                    .registerProtocol('ethereum', 'test', SwidgeProtocolMock, SWIDGE_CONFIG)

          const account = await wdk.getAccountByPath('ethereum', "0'/0/0")

          const protocol = account.getSwidgeProtocol('test')

          expect(SwidgeProtocolMock).toHaveBeenCalledWith(account, SWIDGE_CONFIG)

          expect(protocol).toBeInstanceOf(SwidgeProtocolMock)
        })

        test('should return the swidge protocol registered for the account and the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccountByPath('ethereum', "0'/0/0")

          account.registerProtocol('test', SwidgeProtocolMock, SWIDGE_CONFIG)

          const protocol = account.getSwidgeProtocol('test')

          expect(SwidgeProtocolMock).toHaveBeenCalledWith(account, SWIDGE_CONFIG)

          expect(protocol).toBeInstanceOf(SwidgeProtocolMock)
        })

        test('should throw if no swidge protocol has been registered for the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccountByPath('ethereum', "0'/0/0")

          expect(() => account.getSwidgeProtocol('test'))
            .toThrow('No swidge protocol registered for label: test.')
        })
      })

      describe('getSdaProtocol', () => {
        const SDA_CONFIG = { apiKey: 'dummy-key' }

        let SdaProtocolMock

        beforeEach(() => {
          SdaProtocolMock = jest.fn()

          Object.setPrototypeOf(SdaProtocolMock.prototype, SdaProtocol.prototype)
        })

        test("should return the sda protocol registered for the account's blockchain and the given label", async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
                    .registerProtocol('ethereum', 'test', SdaProtocolMock, SDA_CONFIG)

          const account = await wdk.getAccountByPath('ethereum', "0'/0/0")

          const protocol = account.getSdaProtocol('test')

          expect(SdaProtocolMock).toHaveBeenCalledWith(account, SDA_CONFIG)

          expect(protocol).toBeInstanceOf(SdaProtocolMock)
        })

        test('should return the sda protocol registered for the account and the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccountByPath('ethereum', "0'/0/0")

          account.registerProtocol('test', SdaProtocolMock, SDA_CONFIG)

          const protocol = account.getSdaProtocol('test')

          expect(SdaProtocolMock).toHaveBeenCalledWith(account, SDA_CONFIG)

          expect(protocol).toBeInstanceOf(SdaProtocolMock)
        })

        test('should throw if no sda protocol has been registered for the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccountByPath('ethereum', "0'/0/0")

          expect(() => account.getSdaProtocol('test'))
            .toThrow('No sda protocol registered for label: test.')
        })
      })

      describe('getX402Protocol', () => {
        const X402_CONFIG = { network: 'eip155:84532' }

        let X402ProtocolMock

        beforeEach(() => {
          X402ProtocolMock = jest.fn()

          Object.setPrototypeOf(X402ProtocolMock.prototype, X402Protocol.prototype)
        })

        test("should return the x402 protocol registered for the account's blockchain and the given label", async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
                    .registerProtocol('ethereum', 'test', X402ProtocolMock, X402_CONFIG)

          const account = await wdk.getAccountByPath('ethereum', "0'/0/0")

          const protocol = account.getX402Protocol('test')

          expect(X402ProtocolMock).toHaveBeenCalledWith(account, X402_CONFIG)

          expect(protocol).toBeInstanceOf(X402ProtocolMock)
        })

        test('should return the x402 protocol registered for the account and the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccountByPath('ethereum', "0'/0/0")

          account.registerProtocol('test', X402ProtocolMock, X402_CONFIG)

          const protocol = account.getX402Protocol('test')

          expect(X402ProtocolMock).toHaveBeenCalledWith(account, X402_CONFIG)

          expect(protocol).toBeInstanceOf(X402ProtocolMock)
        })

        test('should throw if no x402 protocol has been registered for the given label', async () => {
          wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

          const account = await wdk.getAccountByPath('ethereum', "0'/0/0")

          expect(() => account.getX402Protocol('test'))
            .toThrow('No x402 protocol registered for label: test.')
        })
      })
    })
  })

  describe('registerWallet', () => {
    test('should throw if a wallet is already registered for the given blockchain', () => {
      wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

      expect(() => wdk.registerWallet('ethereum', WalletManagerMock, CONFIG))
        .toThrow('A wallet is already registered for blockchain: ethereum. Call dispose(["ethereum"]) before re-registering.')
    })

    test('should allow re-registering after dispose', () => {
      wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
      wdk.dispose(['ethereum'])

      expect(wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)).toBe(wdk)
    })
  })

  describe('getFeeRates', () => {
    test('should return the correct fee rates for the given blockchain', async () => {
      const DUMMY_FEE_RATES = { normal: 100n, fast: 200n }

      getFeeRatesMock.mockResolvedValue(DUMMY_FEE_RATES)

      wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

      const feeRates = await wdk.getFeeRates('ethereum')

      expect(feeRates).toEqual(DUMMY_FEE_RATES)
    })

    test('should throw if no wallet has been registered for the given blockchain', async () => {
      await expect(wdk.getFeeRates('ethereum'))
        .rejects.toThrow('No wallet registered for blockchain: ethereum.')
    })
  })

  describe('dispose', () => {
    beforeEach(() => {
      disposeMock.mockClear()
    })

    test('should dispose all wallets when called without arguments', () => {
      wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
      wdk.registerWallet('bitcoin', WalletManagerMock, CONFIG)

      wdk.dispose()

      expect(disposeMock).toHaveBeenCalledTimes(2)
    })

    test('should dispose only the specified wallets', () => {
      wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
      wdk.registerWallet('bitcoin', WalletManagerMock, CONFIG)

      wdk.dispose(['ethereum'])

      expect(disposeMock).toHaveBeenCalledTimes(1)
    })

    test('should unregister the wallet after disposal', async () => {
      wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

      wdk.dispose(['ethereum'])

      await expect(wdk.getAccount('ethereum', 0))
        .rejects.toThrow('No wallet registered for blockchain: ethereum.')
    })

    test('should not affect wallets not in the list', async () => {
      getAccountMock.mockResolvedValue(DUMMY_ACCOUNT)

      wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)
      wdk.registerWallet('bitcoin', WalletManagerMock, CONFIG)

      wdk.dispose(['bitcoin'])

      expect(disposeMock).toHaveBeenCalledTimes(1)
      await expect(wdk.getAccount('ethereum', 0)).resolves.toEqual(DUMMY_ACCOUNT)
    })

    test('should be a no-op when given an empty array', () => {
      wdk.registerWallet('ethereum', WalletManagerMock, CONFIG)

      wdk.dispose([])

      expect(disposeMock).not.toHaveBeenCalled()
    })
  })
})
