// The songs Pillar adds in the film, shared by the phone and desktop captures.
export const song = (id, title, artist, lyrics) => ({ _id: id, id, title, artist, lyrics })
// Public-domain hymns for the opening set; "You Go Before Us" is written for the film.
export const GLORY = song("g1", "To God Be the Glory", "Fanny Crosby", "To God be the glory, great things He hath done\nSo loved He the world that He gave us His Son\n\nPraise the Lord, praise the Lord\nLet the earth hear His voice")
export const PRAISE = song("g2", "Praise to the Lord, the Almighty", "Joachim Neander", "Praise to the Lord, the Almighty, the King of creation\nO my soul, praise Him, for He is thy health and salvation")
export const HOLY = song("g3", "Holy, Holy, Holy", "Reginald Heber", "Holy, holy, holy! Lord God Almighty\nEarly in the morning our song shall rise to Thee")
export const NEW_LYRICS = "Verse 1\nYou go before us in the morning light\nA pillar of cloud, a fire through the night\nWe will not fear the road we cannot see\nFor You are leading, You are leading me\n\nChorus\nLead on, lead on\nOur God goes before\nLead on, lead on\nWe follow You, Lord"
export const NEW = song("g4", "You Go Before Us", "Tobi Lead", NEW_LYRICS)
export const after = (id, label) => ({ after: id, label })

