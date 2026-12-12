/* Eagles Crest Homestay, Kufri: booking settings.

   The Book and Pay pages talk to the Bookings & Bridges booking engine, which keeps
   the calendar for every channel, the prices, the holds and the payments.
     engine    availability, prices, and holding rooms for 30 minutes while the guest pays
     offer     the pay page: what is held, how to pay, and the guest's payment screenshot
     property  Eagles Crest's name in the engine

   The page adds no money up itself: every price shown comes from the engine.
   Only what a guest sees about each room (photos, short lines, and the nightly rate
   shown before dates are chosen) is kept here. */
window.EC = {
  engine: 'https://tewmrvleqtzcdtkojepk.supabase.co/functions/v1/engine',
  offer: 'https://tewmrvleqtzcdtkojepk.supabase.co/functions/v1/offer',
  property: 'eaglescrest-kufri',
  book: 'book.html',
  pay: 'pay.html?t=',

  whatsapp: '917718890660',
  phone: '+917718890660',
  phoneShown: '+91 77188 90660',
  maps: 'https://maps.app.goo.gl/SoagDut8xnNpn4MJ9',

  /* Limits for the guest picker. Adults are 5 years and over (the engine's policy).
     Children under 5 stay free and share the parents' bed: the engine books them as
     `infants`, which take no bed. `kids` on each room type below is ours: how many small
     children can share that room's beds (two per bedroom). */
  maxAdults: 12,
  maxChildren: 8,
  maxNights: 30,

  /* What a guest reads about each room type, by the engine's code. A type the engine
     sells that is not listed here still works, with the engine's own name and blurb. */
  rooms: {
    'DELUXE': {
      name: 'Deluxe Room', rate: 4000,
      lines: ['King-size bed', 'Private bathroom', 'Mountain view'],
      cap: 2, base: 2, kids: 2,
      photos: [
        ['images/booking/deluxe-1.jpg', 'Deluxe Room: king-size bed'],
        ['images/booking/deluxe-2.jpg', 'Deluxe Room: bed and window view'],
        ['images/booking/deluxe-3.jpg', 'Deluxe Room 2: corner windows'],
        ['images/booking/deluxe-4.jpg', 'Deluxe Room: private bathroom'],
        ['images/booking/deluxe-5.jpg', 'Deluxe Room 2'],
      ],
    },
    'FAMILY-SUITE': {
      name: 'Family Suite', rate: 9500,
      lines: ['2 bedrooms with king-size beds', '2 bathrooms', 'Private living and dining area'],
      cap: 5, base: 4, kids: 4,
      photos: [
        ['images/booking/suite-1.jpg', 'Scenic Suite: bedroom with valley-view windows'],
        ['images/booking/suite-2.jpg', 'Scenic Suite: drawing room'],
        ['images/booking/suite-3.jpg', 'Scenic Suite: dining room'],
        ['images/booking/suite-4.jpg', 'Scenic Suite: second bedroom'],
        ['images/booking/suite-5.jpg', 'Airy Suite: bedroom under a wooden ceiling'],
        ['images/booking/suite-6.jpg', 'Airy Suite: private terrace'],
        ['images/booking/suite-7.jpg', 'Airy Suite: living and dining area'],
        ['images/booking/suite-8.jpg', 'Family suites: attached bathroom'],
      ],
    },
    /* Ready for the day B&B sells the two suites apart. */
    'AIRY-SUITE': {
      name: 'Airy Family Suite', rate: 9500,
      lines: ['2 bedrooms with king-size beds', '2 bathrooms', 'Wooden ceilings and a terrace'],
      cap: 5, base: 4, kids: 4,
      photos: [['images/booking/suite-5.jpg', 'Airy Suite: bedroom'], ['images/booking/suite-6.jpg', 'Airy Suite: terrace'], ['images/booking/suite-7.jpg', 'Airy Suite: living and dining area']],
    },
    'SCENIC-SUITE': {
      name: 'Scenic Family Suite', rate: 9500,
      lines: ['2 bedrooms with king-size beds', '2 bathrooms', 'Drawing room and dining room'],
      cap: 5, base: 4, kids: 4,
      photos: [['images/booking/suite-1.jpg', 'Scenic Suite: bedroom'], ['images/booking/suite-2.jpg', 'Scenic Suite: drawing room'], ['images/booking/suite-3.jpg', 'Scenic Suite: dining room']],
    },
    'FULL-COTTAGE': {
      name: 'Full Cottage', rate: 25000,
      lines: ['All 4 rooms for your group', 'Both family suites and both deluxe rooms', 'Up to 12 adults'],
      cap: 12, base: 12, kids: 8,
      photos: [
        ['images/booking/cottage-1.jpg', 'Eagles Crest, with the outdoor seating area'],
        ['images/booking/cottage-2.jpg', 'Eagles Crest at night'],
        ['images/booking/suite-2.jpg', 'Scenic Suite: drawing room'],
        ['images/booking/cottage-4.jpg', 'Airy Suite: view from the terrace'],
        ['images/booking/cottage-5.jpg', 'Outdoor seating at dusk'],
        ['images/booking/cottage-6.jpg', 'Eagles Crest in the snow, January'],
      ],
    },
  },

  /* While B&B sells one Family Suite type, the guest can still say which suite
     they would like. It goes in the booking note; the desk assigns the room. */
  suitePrefs: [
    { id: 'scenic', label: 'Scenic Suite', note: 'drawing room and dining room' },
    { id: 'airy', label: 'Airy Suite', note: 'wooden ceilings and a private terrace' },
  ],
};
