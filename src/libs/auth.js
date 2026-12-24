// Auth.js v5 config. Route handlers and server components (all Node.js
// runtime, unlike middleware) import from here. The Credentials provider
// keeps calling the existing /api/login route rather than querying
// Sequelize directly - that route already does the real bcrypt-backed
// check against the Users table (src/app/api/login/route.js), so this
// preserves exactly what was already working rather than duplicating it.

import NextAuth from 'next-auth'
import CredentialProvider from 'next-auth/providers/credentials'
import GoogleProvider from 'next-auth/providers/google'

import { authConfig } from '@/libs/auth.config'
import { userForGoogleProfile } from '@/libs/googleSignIn'

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,

  providers: [
    CredentialProvider({
      name: 'Credentials',
      type: 'credentials',
      credentials: {},
      async authorize( credentials )
      {
        const { email, password } = credentials

        const res = await fetch( `${process.env.API_URL}/login`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify( { email, password } ),
        })

        if( res.status === 200 )
          return await res.json()

        // Null is a wrong email or password (the login page sees
        // "CredentialsSignin"); throwing is a fault of ours ("Configuration")
        if( res.status === 401 )
          return null

        throw new Error( `Password check failed: ${res.status}` )
      },
    }),
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    }),
  ],

  callbacks: {
    // Google vouches for who someone is, not that they may use the console:
    // only people on the Users page may. Refused, they land back on /login.
    async signIn( {account, profile} )
    {
      return account?.provider !== 'google' || Boolean( await userForGoogleProfile( profile ) )
    },
    async jwt( {token, user, account, profile} )
    {
      if( user && account?.provider === 'google' )
      {
        const person = await userForGoogleProfile( profile )

        if( !person )
          return null

        token.id = String( person.id )
        token.name = [person.firstName, person.lastName].filter( Boolean ).join( ' ' )
        token.email = person.email
      }
      else if( user )
      {
        token.id = user.id
        token.name = user.name
        token.email = user.email
      }

      // Google sign-ins from before that check hold a random id, not a
      // Person's: end those sessions
      return /^\d+$/.test( String( token.id ) ) ? token : null
    },
    async session( {session, token} )
    {
      if( session.user )
      {
        session.user.id = token.id
        session.user.name = token.name
        session.user.email = token.email
      }

      return session
    },
  },
})
