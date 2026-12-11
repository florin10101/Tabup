# Guide to run ios app on XCode

1. Place `run-tabup-ios.command` file in *Desktop/Projects*
2. Open up a terminal and run `cd Desktop/Projects`, press **Return**
3. Then paste `chmod +x ~/Desktop/Projects/run-tabup-ios.command` into terminal run press **Return** (This has to be done only for the first time)
4. Double click on the `run-tabup-ios.command` file in _Desktop/Projects_ directory.
> Once you double click on this file, it will pull all the lates changes from GitHub and open up XCode with the project.
5. Once the project is opened, you have to make the below change to the `Info.plist` file from XCode. (Note that this is also needed to be done for the first time.) 

## Info.plist change

![Info.plist image](D:/info-plist.png)
1. Open the Info.plist file from the left side explorer as it is shown in the image above.
2. When hover over the top level key (Information Property List), you will see a + icon. Click on that.
3. From the newly added entry, try to search for **Privacy - Photo Library Usage Description**. When you find it, select and add it.
4. The cell right next to the newly added entry (in Value column), by default will be empty. Add "Tab up needs photo access to read and attach images". 
5. We need to do this entire process two more times for, 

|                Key                                    |                            Value                    |
| ----------------------------------------------------- | ----------------------------------------------------|
| Privacy - Photo Library Additions Usage Description   | Tab up needs photo access to read and attach images |
| Privacy - Camera Usage Description                    | Tab up needs the camera to capture images           |