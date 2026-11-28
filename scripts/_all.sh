#!/bin/sh
# 临时：验收脚本串跑（结果写到 $1 目录）
O=$1
node scripts/make-initial.mjs 6 > $O/mkinit6.txt 2>&1
LEVEL=6 node scripts/sim-test.mjs 120 - 0.5 0 snap > $O/simtest6.txt 2>&1
LEVEL=6 node scripts/finale-test.mjs > $O/finale6.txt 2>&1
node scripts/m6-test.mjs train 120 > $O/m6train.txt 2>&1
node scripts/m6-test.mjs targets > $O/m6targets.txt 2>&1
node scripts/m6-test.mjs chain 120 > $O/m6chain.txt 2>&1
node scripts/m6-test.mjs rocket 600 > $O/m6rocket.txt 2>&1
node scripts/_dbg2.mjs cannon 15 > $O/cannon-full.txt 2>&1
echo done > $O/all3.done
